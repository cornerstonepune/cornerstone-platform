"""The Curriculum Studio's list of builds (ADR 0211, #1390): `GET /studio/builds` answers a person holding the `studio`
right (owner, Curriculum lead) with each build and its chain of ten steps and two gates (ADR 0195 order), each step with
what it made and how much of the machine's work people kept as is. Anyone else is refused. The website's calls run on the
test's own transaction, rolled back; the people are placeholders (tests/rows.py)."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}

CHAIN = [
    ("code", "1 Read the source"),
    ("person", "2 Pick strands"),
    ("ai", "3 Write objectives"),
    ("ai", "4 Link to framework"),
    ("code", "5 Order into units"),
    ("gate", "Gate 1"),
    ("ai", "6 Lessons"),
    ("ai", "7 Misconceptions"),
    ("code", "8 Questions at 4 levels"),
    ("ai", "9 Second checker"),
    ("gate", "Gate 2"),
    ("code", "10 Publish"),
]


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    with db.connect() as conn:
        app.dependency_overrides[deps.get_conn] = lambda: conn
        try:
            with TestClient(app) as client:
                yield client, conn
        finally:
            app.dependency_overrides.clear()
            conn.rollback()


def _person(conn, role=None):
    sid, email = rows.a_member_of_staff(conn)
    if role:
        grant(conn, rows.tenant(conn), sid, role, settings.school_today(conn), "test")
    return email


def _builds(client, email):
    return client.get("/studio/builds", headers=H, params={"actor": email})


def test_a_curriculum_lead_sees_maths_g1_to_g4_built_from_the_framework_with_the_chain_in_order(engine):
    client, conn = engine
    got = _builds(client, _person(conn, "curriculum_lead"))
    assert got.status_code == 200, got.text
    maths = [b for b in got.json()["builds"] if b["subject"] == "NUM" and b["source_ref"] == "CAM-PRI-MAT-0096"]
    assert [b["grade"] for b in maths] == ["G1", "G2", "G3", "G4"]
    assert {b["source_kind"] for b in maths} == {"framework"}
    for b in maths:
        assert [(s["kind"], s["name"]) for s in b["steps"]] == CHAIN


def test_an_owner_sees_the_builds_but_an_educator_without_the_studio_right_and_a_stranger_are_refused(engine):
    client, conn = engine
    assert _builds(client, _person(conn, "owner")).status_code == 200
    educator = _builds(client, _person(conn))
    assert educator.status_code == 403
    assert "builds" not in educator.json()
    assert _builds(client, "nobody@school.invalid").status_code == 403
