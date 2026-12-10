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
