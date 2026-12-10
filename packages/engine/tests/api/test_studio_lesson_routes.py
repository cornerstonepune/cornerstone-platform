"""The Curriculum Studio's lesson page (#1396, ADR 0211, drawing s5): `GET /studio/builds/{id}/lessons/{code}` gives one
lesson in Engage → Understand → Connect order with code's checks, the checker's note and the questions of its objective at
each level; a line edited in place goes through `POST /studio/fixes` (step `lessons`, an answer) and joins the fix log; and
`POST /studio/lessons/sign` signs ONE lesson by ADR 0200's rule: while config `curriculum.lesson.single_signer_until_educators`
is on, the subject's named signer alone makes it live, marked pre-educator; with it off, an educator signs and the signer
countersigns. No route signs more than the one lesson named. The website's calls run on the test's own transaction, rolled
back; the people are placeholders (tests/rows.py)."""

import json
import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from tests import rows, studio_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}
FLAG = "curriculum.lesson.single_signer_until_educators"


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


def _person(conn, role="curriculum_lead"):
    sid, email = rows.a_member_of_staff(conn)
    t = rows.tenant(conn)
    cls = rows.a_class(conn, f"Lesson {str(sid)[:8]}") if role == "class_teacher" else None
    grant(conn, t, sid, role, settings.school_today(conn), "test", class_id=cls)
    return sid, email


def _written(conn, code="TST-L2"):
    """Lesson `code` of the test's build given three parts of its own, so their order and lines can be told apart."""
    conn.execute(
        "update lesson set engage = %s, understand = %s, connect = %s, minutes = 30, outcome = 'The child can add.',"
        " misconception = 'M1: drops the zero', response = 'Build it on the mat.', as_made = %s"
        " where tenant_id = %s and code = %s",
        (
            json.dumps({"minutes": 4, "steps": ["Engage one", "Engage two"]}),
            json.dumps({"minutes": 20, "steps": ["Build 23 + 4 = 27 with rods"]}),
            json.dumps({"minutes": 6, "steps": ["In the maths book: write three sums"]}),
            json.dumps({"worked_examples": [{"expr": "23 + 4", "answer": "27"}]}),
            rows.tenant(conn),
            code,
        ),
    )


def _lesson(client, email, build, code="TST-L2"):
    return client.get(f"/studio/builds/{build}/lessons/{code}", headers=H, params={"actor": email})


def test_a_lesson_reads_engage_then_understand_then_connect_with_its_objective_and_status(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _person(conn)
    got = _lesson(client, email, made["id"])
    assert got.status_code == 200, got.text
    lesson = got.json()["lesson"]
    assert [p["part"] for p in lesson["parts"]] == ["engage", "understand", "connect"]
    assert lesson["parts"][0]["steps"] == ["Engage one", "Engage two"]
    assert [p["minutes"] for p in lesson["parts"]] == [4, 20, 6]
    assert (lesson["code"], lesson["lo"], lesson["status"], lesson["outcome"]) == (
        "TST-L2",
        "TST-LO-2",
        "checked",
        "The child can add.",
    )


def test_the_lesson_page_refuses_the_office_and_a_lesson_not_of_this_curriculum(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, office = _person(conn, "office")
    assert _lesson(client, office, made["id"]).status_code == 403
    _, lead = _person(conn)
    assert _lesson(client, lead, made["id"], "NO-SUCH-LESSON").status_code == 404


def _fix(client, email, build, change, code="TST-L2"):
    return client.post(
        "/studio/fixes",
        headers=H,
        json={"actor": email, "build": build, "step": "lessons", "kind": "answer", "key": code, "change": change},
    )


def test_a_line_edited_in_place_changes_the_lesson_and_joins_the_fix_log_with_the_version_that_made_it(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    sid, email = _person(conn)
    got = _fix(client, email, made["id"], {"part": "engage", "line": 2, "text": "Engage two, as a game"})
    assert got.status_code == 200, got.text
    lesson = _lesson(client, email, made["id"]).json()["lesson"]
    assert lesson["parts"][0]["steps"] == ["Engage one", "Engage two, as a game"]
    fix = conn.execute(
        "select step_key, target_table, target_key, kind, before, after, prompt_version, \"by\" from curriculum_fix"
        " where build_id = %s",
        (made["id"],),
    ).fetchone()
    assert dict(fix) == {
        "step_key": "lessons",
        "target_table": "lesson",
        "target_key": "TST-L2",
        "kind": "answer",
        "before": {"part": "engage", "line": 2, "text": "Engage two"},
        "after": {"part": "engage", "line": 2, "text": "Engage two, as a game"},
        "prompt_version": "skill.lesson v1",
        "by": sid,
    }


def test_the_outcome_and_what_to_say_back_are_lines_too(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _person(conn)
    assert _fix(client, email, made["id"], {"part": "outcome", "text": "The child can add ones."}).status_code == 200
    assert _fix(client, email, made["id"], {"part": "response", "text": "Show it with rods."}).status_code == 200
    lesson = _lesson(client, email, made["id"]).json()["lesson"]
    assert (lesson["outcome"], lesson["response"]) == ("The child can add ones.", "Show it with rods.")


def test_a_line_that_is_not_there_a_blank_line_and_a_live_lesson_are_refused_and_nothing_is_logged(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _person(conn)
    assert _fix(client, email, made["id"], {"part": "engage", "line": 3, "text": "x"}).status_code == 404
    assert _fix(client, email, made["id"], {"part": "engage", "line": 1, "text": "  "}).status_code == 400
    assert _fix(client, email, made["id"], {"part": "intro", "line": 1, "text": "x"}).status_code == 400
    live = _fix(client, email, made["id"], {"part": "engage", "line": 1, "text": "x"}, code="TST-L3")
    assert live.status_code == 409
    assert "live" in live.json()["detail"]
    assert conn.execute("select count(*) as n from curriculum_fix where build_id = %s", (made["id"],)).fetchone()["n"] == 0
