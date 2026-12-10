"""Starting a curriculum from the library (#1397, drawing s2): `POST /studio/builds` makes one build (subject + grade +
source + strands) and runs steps 3 to 5 (write objectives, link to the framework, order into units) in the background,
then stops at gate 1. `GET /studio/library` gives the wizard its choices from rows, and `GET /studio/start/estimate`
prices steps 3 to 5 by code before anything is made. The model is faked at its adapter; the website's calls and the
background work share the test's transaction, rolled back. The rows are tests/studio_start_rows.py's."""

import os

import pytest

from tests import rows
from tests import studio_start_rows as lib
from tests.studio_runs import H, _lead, _priced, _step
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _begin(client, email, **over):
    body = {"actor": email, "subject": "NUM", "grade": lib.GRADE, "source_kind": "framework", "source_ref": lib.FW,
            "strands": [], **over}  # fmt: skip
    return client.post("/studio/builds", headers=H, json=body)


def _home(client, email):
    got = client.get("/studio/builds", headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return {b["id"]: b for b in got.json()["builds"]}


def test_starting_from_a_framework_in_the_library_makes_one_build_with_its_source_and_strands(
    engine, monkeypatch
):
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    lead = _lead(conn)
    got = _begin(client, lead, strands=[lib.STRANDS[0]])
    assert got.status_code == 202, got.text
    made = _home(client, lead)[got.json()["build"]]
    assert (made["subject"], made["grade"], made["source_kind"], made["source_ref"], made["strands"]) == (
        "NUM",
        lib.GRADE,
        "framework",
        lib.FW,
        [lib.STRANDS[0]],
    )


def test_start_writes_the_objectives_links_them_orders_them_into_units_and_stops_at_gate_1(
    engine, monkeypatch
):
    """The grade's three statements (Stage X) become three objectives, each linked to the framework, ordered into two
    units by their strand; gate 1 and every step after it have not run."""
    client, conn = engine
    lib.a_library(conn)
    asked = lib.model(monkeypatch)
    lead = _lead(conn)
    build = _begin(client, lead).json()["build"]
    objectives = _step(client, lead, build, "objectives")
    assert (objectives["count"], objectives["run"]["state"], objectives["run"]["done"]) == (3, "done", 3)
    assert all(a["wording"].startswith("The child shows how to ") for a in objectives["answers"])
    link = _step(client, lead, build, "link")
    assert sorted(m["statement"] for m in link["mappings"]) == ["9Gs.01", "9Nc.01", "9Nc.02"]
    assert link["run"]["state"] == "done"
    units = _step(client, lead, build, "units")
    assert (units["count"], units["run"]["state"]) == (2, "done")
    for later in ("g1", "lessons", "questions"):
        assert _step(client, lead, build, later)["run"] is None, later
    assert not [p for _, p in asked if p.startswith("skill.lesson")]


def test_a_start_with_one_strand_writes_and_links_only_that_strands_statements(engine, monkeypatch):
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    lead = _lead(conn)
    build = _begin(client, lead, strands=[lib.STRANDS[0]]).json()["build"]
    assert _step(client, lead, build, "objectives")["count"] == 2
    assert sorted(m["statement"] for m in _step(client, lead, build, "link")["mappings"]) == [
        "9Nc.01",
        "9Nc.02",
    ]
    assert _step(client, lead, build, "units")["count"] == 1


def test_a_subject_the_school_has_never_built_runs_to_gate_1_with_no_code_naming_it(engine, monkeypatch):
    """C5: a second subject is rows only (a subject, a framework, its stmt.scope); its units are its own, beside maths'."""
    client, conn = engine
    lib.a_library(conn, subject="TSS", label="Test subject")
    lib.model(monkeypatch)
    lead = _lead(conn)
    got = _begin(client, lead, subject="TSS")
    assert got.status_code == 202, got.text
    build = got.json()["build"]
    assert _step(client, lead, build, "objectives")["count"] == 3
    assert len(_step(client, lead, build, "link")["mappings"]) == 3
    units = _step(client, lead, build, "units")
    assert (units["count"], units["run"]["state"]) == (2, "done")
    assert {a["code"].startswith("U-TSS-") for a in units["answers"]} == {True}
    assert _step(client, lead, build, "g1")["run"] is None


def _library(client, email, **params):
    got = client.get("/studio/library", headers=H, params={"actor": email, **params})
    assert got.status_code == 200, got.text
    return got.json()


def test_the_library_offers_the_subjects_grades_and_the_subjects_frameworks_with_the_grades_strands(
    engine, monkeypatch
):
    """Drawing s2: each framework says how many statements it has and which levels the grade uses (and how many
    statements that is); each strand its statement codes, its statements at the grade's levels, and how many of the
    school's objectives already hold one."""
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    lead = _lead(conn)
    got = _library(client, lead, subject="NUM", grade=lib.GRADE, framework=lib.FW)
    assert {"code": "NUM", "name": "Maths"} in got["subjects"]
    assert lib.GRADE in [g["code"] for g in got["grades"]]
    fw = next(f for f in got["frameworks"] if f["code"] == lib.FW)
    assert (fw["name"], fw["statements"], fw["levels"], fw["at_grade"]) == (
        "Test framework",
        4,
        ["Stage X"],
        3,
    )
    assert got["strands"] == [
        {"strand": "Number · Counting", "codes": ["9Nc"], "statements": 2, "objectives": 0},
        {"strand": "Geometry · Shapes", "codes": ["9Gs"], "statements": 1, "objectives": 0},
    ]
    assert got["own"] == {"objectives": 0, "units": 0}
    _begin(client, lead, strands=[lib.STRANDS[0]])
    again = _library(client, lead, subject="NUM", grade=lib.GRADE, framework=lib.FW)
    assert [s["objectives"] for s in again["strands"]] == [2, 0]
    assert again["own"] == {"objectives": 2, "units": 1}
    assert lib.FW not in [
        f["code"] for f in _library(client, lead, subject="ENG", grade=lib.GRADE)["frameworks"]
    ]


def _priced_start(client, email, **over):
    params = {"actor": email, "subject": "NUM", "grade": lib.GRADE, "source_kind": "framework", "source_ref": lib.FW,
              **over}  # fmt: skip
    return client.get("/studio/start/estimate", headers=H, params=params)


def test_steps_3_to_5_are_priced_by_code_before_anything_is_made(engine):
    """Every call ₹3: step 3 a writer and a checker call for each of the three statements, one in five retried (₹21.6,
    worst ₹36); step 4 one call a statement (₹9); step 5 code (₹0). One strand: two statements."""
    client, conn = engine
    lib.a_library(conn)
    _priced(conn, 3)
    lead = _lead(conn)
    got = _priced_start(client, lead)
    assert got.status_code == 200, got.text
    est = got.json()["estimate"]
    assert [(s["step"], s["items"], round(s["rupees"], 2)) for s in est["steps"]] == [
        ("objectives", 3, 21.6),
        ("link", 3, 9.0),
        ("units", 0, 0.0),
    ]
    assert (round(est["rupees"], 2), round(est["worst_rupees"], 2), est["statements"]) == (30.6, 45.0, 3)
    one = _priced_start(client, lead, strands=[lib.STRANDS[0]]).json()["estimate"]
    assert [s["items"] for s in one["steps"]] == [2, 2, 0]
    assert (
        conn.execute(
            "select count(*) as n from curriculum_build where source_ref = %s", (lib.FW,)
        ).fetchone()["n"]
        == 0
    )


def test_a_second_start_of_the_same_subject_grade_and_source_is_refused(engine, monkeypatch):
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    lead = _lead(conn)
    assert _begin(client, lead).status_code == 202
    again = _begin(client, lead)
    assert again.status_code == 409, again.text
    assert "already" in again.json()["detail"]


def test_a_start_from_the_schools_own_objectives_writes_its_lines_skips_linking_and_orders_them(
    engine, monkeypatch
):
    """No framework: step 3 writes the grade's two lines not yet objectives, step 4 has nothing to link to, step 5 puts
    them in their unit; then gate 1."""
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    for code, title in (("TST-OWN-1", "Adds two numbers"), ("TST-OWN-2", "Takes one number from another")):
        conn.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source)"
            " values (%s, %s, %s, 'Maths', 'NUM', 'Adding and taking away', %s, 'Foundational', 'school')",
            (rows.tenant(conn), code, lib.GRADE, title),
        )
    lead = _lead(conn)
    got = _begin(client, lead, source_kind="objectives", source_ref="")
    assert got.status_code == 202, got.text
    build = got.json()["build"]
    objectives = _step(client, lead, build, "objectives")
    assert (objectives["count"], objectives["run"]["done"]) == (2, 2)
    assert _step(client, lead, build, "link")["run"] is None
    assert (
        _step(client, lead, build, "units")["count"],
        _step(client, lead, build, "units")["run"]["state"],
    ) == (
        1,
        "done",
    )
