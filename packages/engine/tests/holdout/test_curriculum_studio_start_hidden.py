"""Money and access for Start a curriculum (#1397, ADR 0124, ADR 0211): a start whose steps 3 to 5 would take any of their
campaigns past its cap is refused before anything is made or asked; a person without the `curriculum` right is refused on
the library, the estimate and Start, and nothing is made."""

import os

import pytest

from tests import studio_start_rows as lib
from tests.holdout.test_curriculum_studio_runs_hidden import _campaign
from tests.studio_runs import H, _lead, _priced
from tests.studio_runs import engine as engine  # the run routes' fixture, on the test's transaction

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

BODY = {"subject": "NUM", "grade": lib.GRADE, "source_kind": "framework", "source_ref": lib.FW, "strands": []}


def _made(conn):
    return conn.execute(
        "select (select count(*) from curriculum_build where source_ref = %s)"
        " + (select count(*) from learning_objective where band = %s) as n",
        (lib.FW, lib.GRADE),
    ).fetchone()["n"]


def test_a_start_whose_step_4_would_pass_its_campaigns_cap_is_refused_before_anything_is_made(
    engine, monkeypatch
):
    """Step 4 asks a call a statement: three statements at ₹3 = ₹9, past a cap of $0.05 = ₹4.40. Step 3's campaign has
    room, so only an up-front check of every step refuses it."""
    client, conn = engine
    lib.a_library(conn)
    _priced(conn, 3)
    _campaign(conn, 0.05, purposes=("statement_match",))
    asked = lib.model(monkeypatch)
    got = client.post("/studio/builds", headers=H, json={"actor": _lead(conn), **BODY})
    assert got.status_code == 402, got.text
    assert "cap" in got.json()["detail"]
    assert asked == []
    assert _made(conn) == 0


@pytest.mark.parametrize("who", ["office", "stranger"])
def test_start_and_its_library_and_estimate_refuse_a_person_without_the_curriculum_right(
    engine, monkeypatch, who
):
    client, conn = engine
    lib.a_library(conn)
    asked = lib.model(monkeypatch)
    actor = _lead(conn, "office") if who == "office" else "nobody@cornerstone.test"
    for got in (
        client.get(
            "/studio/library", headers=H, params={"actor": actor, "subject": "NUM", "grade": lib.GRADE}
        ),
        client.get("/studio/start/estimate", headers=H, params={"actor": actor, **BODY}),
        client.post("/studio/builds", headers=H, json={"actor": actor, **BODY}),
    ):
        assert got.status_code == 403, got.text
        assert set(got.json()) == {"detail"}
    assert asked == []
    assert _made(conn) == 0
