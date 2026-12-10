"""The Curriculum Studio's list of builds (ADR 0211, #1390): `GET /studio/builds` answers a person holding the `curriculum`
right (every educator, coordinator, Curriculum lead and owner; Nimish, 2026-12-10) with each build and its chain of ten steps and two gates (ADR 0195 order), each step with
what it made and how much of the machine's work people kept as is. Anyone else is refused. The website's calls run on the
test's own transaction, rolled back; the people are placeholders (tests/rows.py)."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from engine.curriculum import studio_fix
from tests import rows, studio_rows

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
    ("ai", "8 Questions at 4 levels"),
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
        t = rows.tenant(conn)
        # a class educator is held for one class: a placeholder class of their own
        cls = rows.a_class(conn, f"Studio {str(sid)[:8]}") if role == "class_teacher" else None
        grant(conn, t, sid, role, settings.school_today(conn), "test", class_id=cls)
    return email


def _builds(client, email):
    return client.get("/studio/builds", headers=H, params={"actor": email})


def test_a_curriculum_lead_sees_maths_g1_to_g4_built_from_the_framework_with_the_chain_in_order(engine):
    client, conn = engine
    got = _builds(client, _person(conn, "curriculum_lead"))
    assert got.status_code == 200, got.text
    maths = [
        b for b in got.json()["builds"] if b["subject"] == "NUM" and b["source_ref"] == "CAM-PRI-MAT-0096"
    ]
    assert [b["grade"] for b in maths] == ["G1", "G2", "G3", "G4"]
    assert {b["source_kind"] for b in maths} == {"framework"}
    for b in maths:
        assert [(s["kind"], s["name"]) for s in b["steps"]] == CHAIN


def test_an_owner_and_a_class_educator_see_the_builds_but_the_office_and_a_stranger_are_refused(engine):
    client, conn = engine
    assert _builds(client, _person(conn, "owner")).status_code == 200
    assert _builds(client, _person(conn, "class_teacher")).status_code == 200
    office = _builds(client, _person(conn, "office"))
    assert office.status_code == 403
    assert "builds" not in office.json()
    assert _builds(client, "nobody@school.invalid").status_code == 403


def _steps(client, email, build_id):
    build = next(b for b in _builds(client, email).json()["builds"] if b["id"] == build_id)
    return {s["key"]: s for s in build["steps"]}


def test_each_step_counts_what_it_made_for_its_subject_and_grade_and_a_gate_counts_what_was_signed(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    steps = _steps(client, _person(conn, "curriculum_lead"), made["id"])
    counts = {k: s["count"] for k, s in steps.items()}
    assert counts == {
        "read": 2,
        "strands": None,
        "objectives": 3,
        "link": 2,
        "units": 2,
        "g1": 1,
        "lessons": 3,
        "misconceptions": None,
        "questions": 1,
        "checker": None,
        "g2": 1,
        "publish": None,
    }
    assert steps["lessons"]["by_status"] == {"draft": 1, "checked": 1, "live": 1}
    assert steps["lessons"]["pre_educator"] == 1


def test_the_route_shows_how_much_of_the_machines_work_was_kept_and_none_where_it_made_nothing(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    studio_fix.record_fix(
        conn,
        rows.tenant(conn),
        build_id=made["id"],
        step_key="link",
        target_table="objective_statement",
        target_key=made["links"][0],
        kind="mapping",
        before={"statement": "S1"},
        after={"statement": "S2"},
        by=made["staff"],
    )
    steps = _steps(client, _person(conn, "curriculum_lead"), made["id"])
    assert (steps["link"]["accuracy"], steps["units"].get("accuracy"), steps["read"].get("accuracy")) == (
        0.5,
        None,  # code places objectives: counts, no AI-kept share (S8)
        None,
    )
