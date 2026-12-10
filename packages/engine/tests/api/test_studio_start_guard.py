"""Start a curriculum, round 2 of the review (#1397, ADR 0124, ADR 0211): the worst case of every step that spends from
one campaign is added up and held against that campaign's cap once; the estimate shows each campaign's cap and spend; a
refused start leaves no curriculum behind; and the source must be a framework of the chosen subject in the school's
library (a subject with none starts only from the school's own objectives). The rows are tests/studio_start_rows.py's."""

import os

import pytest

from engine.curriculum import studio, studio_run
from tests import studio_start_rows as lib
from tests.holdout.test_curriculum_studio_runs_hidden import _campaign
from tests.studio_runs import H, _lead, _priced
from tests.studio_runs import engine as engine  # the run routes' fixture, on the test's transaction

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

BODY = {"subject": "NUM", "grade": lib.GRADE, "source_kind": "framework", "source_ref": lib.FW, "strands": []}
BOTH = ("skill.learning-objective", "skill.learning-objective.validate", "statement_match")


def _builds(conn):
    return conn.execute(
        "select count(*) as n from curriculum_build where grade = %s", (lib.GRADE,)
    ).fetchone()["n"]


def test_steps_that_spend_from_one_campaign_are_added_up_against_its_cap(engine, monkeypatch):
    """Step 3 worst ₹36 and step 4 worst ₹9 both spend from one campaign of $0.45 = ₹39.60: each fits alone, the two
    together (₹45) do not, so Start is refused before anything is made."""
    client, conn = engine
    lib.a_library(conn)
    _priced(conn, 3)
    _campaign(conn, 0.45, purposes=BOTH)
    asked = lib.model(monkeypatch)
    got = client.post("/studio/builds", headers=H, json={"actor": _lead(conn), **BODY})
    assert got.status_code == 402, got.text
    assert "₹45" in got.json()["detail"]
    assert asked == []
    assert _builds(conn) == 0


def test_the_estimate_shows_each_campaigns_cap_spend_and_the_worst_the_start_adds(engine):
    client, conn = engine
    lib.a_library(conn)
    _priced(conn, 3)
    _campaign(conn, 1.0, purposes=BOTH)
    got = client.get("/studio/start/estimate", headers=H, params={"actor": _lead(conn), **BODY})
    assert got.status_code == 200, got.text
    caps = {c["campaign"]: c for c in got.json()["estimate"]["caps"]}
    assert round(caps["studio-test"]["worst_inr"], 2) == 45.0
    assert round(caps["studio-test"]["cap_inr"], 2) == 88.0
    assert caps["studio-test"]["spent_inr"] == 0


def test_a_start_refused_after_the_curriculum_row_is_written_leaves_no_curriculum(engine, monkeypatch):
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)

    def refused(*_a, **_k):
        raise studio.Refused(409, "This step is already running for this curriculum.")

    monkeypatch.setattr(studio_run, "estimate", refused)
    got = client.post("/studio/builds", headers=H, json={"actor": _lead(conn), **BODY})
    assert got.status_code == 409, got.text
    assert _builds(conn) == 0


@pytest.mark.parametrize("ref", ["NO-SUCH-FW", "OTHER-FW"])
def test_a_source_that_is_not_a_library_framework_of_the_subject_is_refused(engine, monkeypatch, ref):
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    conn.execute(
        "insert into framework (tenant_id, code, name, publisher, kind) select tenant_id, 'OTHER-FW', 'Other', 'T',"
        " 'school' from framework where code = %s",
        (lib.FW,),
    )
    got = client.post("/studio/builds", headers=H, json={"actor": _lead(conn), **{**BODY, "source_ref": ref}})
    assert got.status_code == 400, got.text
    assert "library" in got.json()["detail"]
    assert _builds(conn) == 0


def test_a_subject_with_no_framework_starts_only_from_the_schools_own_objectives(engine, monkeypatch):
    client, conn = engine
    lib.a_library(conn)
    conn.execute(
        "insert into subject (tenant_id, code, name) select tenant_id, 'TSN', 'No framework' from framework"
        " where code = %s on conflict do nothing",
        (lib.FW,),
    )
    lib.model(monkeypatch)
    got = client.post("/studio/builds", headers=H, json={"actor": _lead(conn), **{**BODY, "subject": "TSN"}})
    assert got.status_code == 400, got.text
    assert "own objectives" in got.json()["detail"]
    assert _builds(conn) == 0
