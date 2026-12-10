"""Starting a curriculum from the library (#1397, drawing s2): `POST /studio/builds` makes one build (subject + grade +
source + strands) and runs steps 3 to 5 (write objectives, link to the framework, order into units) in the background,
then stops at gate 1. `GET /studio/library` gives the wizard its choices from rows, and `GET /studio/start/estimate`
prices steps 3 to 5 by code before anything is made. The model is faked at its adapter; the website's calls and the
background work share the test's transaction, rolled back. The rows are tests/studio_start_rows.py's."""

import os

import pytest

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


def test_starting_from_a_framework_in_the_library_makes_one_build_with_its_source_and_strands(engine, monkeypatch):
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


def test_start_writes_the_objectives_links_them_orders_them_into_units_and_stops_at_gate_1(engine, monkeypatch):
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
    assert sorted(m["statement"] for m in _step(client, lead, build, "link")["mappings"]) == ["9Nc.01", "9Nc.02"]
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


def test_the_library_offers_the_subjects_grades_and_the_subjects_frameworks_with_the_grades_strands(engine, monkeypatch):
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
    assert (fw["name"], fw["statements"], fw["levels"], fw["at_grade"]) == ("Test framework", 4, ["Stage X"], 3)
    assert got["strands"] == [
        {"strand": "Number · Counting", "codes": ["9Nc"], "statements": 2, "objectives": 0},
        {"strand": "Geometry · Shapes", "codes": ["9Gs"], "statements": 1, "objectives": 0},
    ]
    assert got["own"] == {"objectives": 0, "units": 0}
    _begin(client, lead, strands=[lib.STRANDS[0]])
    again = _library(client, lead, subject="NUM", grade=lib.GRADE, framework=lib.FW)
    assert [s["objectives"] for s in again["strands"]] == [2, 0]
    assert again["own"] == {"objectives": 2, "units": 1}
    assert lib.FW not in [f["code"] for f in _library(client, lead, subject="ENG", grade=lib.GRADE)["frameworks"]]
