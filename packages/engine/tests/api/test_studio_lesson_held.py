"""Round 2 of the review, the fixes that contradict earlier tests (#1396, ADR 0195, ADR 0200): an edit to a checked lesson
sends it back to be checked, so the signer never signs words the checker did not see; the page never shows a checker's note
no one wrote; with the setting off only an educator of a class of the lesson's grade signs first; a line that is not there
is refused in words (400)."""

import os

import pytest

from engine.core import settings
from engine.core.staff_write import grant
from tests import rows, studio_rows
from tests.api.test_studio_lesson_routes import _fix, _lesson, _person, _rules, _sign, _state, _written
from tests.api.test_studio_lesson_routes import engine as engine  # the lesson routes' fixture

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def test_an_edit_to_a_checked_lesson_sends_it_back_to_the_checker(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _rules(conn, True)
    assert (
        _fix(
            client, email, made["id"], {"part": "engage", "line": 1, "text": "Engage one, again"}
        ).status_code
        == 200
    )
    got = conn.execute(
        "select status, checked_by from lesson where tenant_id = %s and code = 'TST-L2'", (rows.tenant(conn),)
    ).fetchone()
    assert (got["status"], got["checked_by"]) == ("draft", None)
    page = _lesson(client, email, made["id"]).json()["lesson"]
    assert page["signing"]["next"] is None and page["checker"] is None
    assert _sign(client, email, made["id"], version=2).status_code == 409


def test_the_checker_shows_who_checked_and_no_note_no_one_wrote(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _person(conn)
    assert _lesson(client, email, made["id"]).json()["lesson"]["checker"] == {
        "by": "skill.lesson.validate v1"
    }


def test_with_the_setting_off_only_an_educator_of_the_lessons_grade_signs_first(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _rules(conn, False)
    _, elsewhere = _person(conn, "class_teacher")  # a class of another grade
    page = _lesson(client, elsewhere, made["id"]).json()["lesson"]["signing"]
    assert page["can_sign"] is False
    assert _sign(client, elsewhere, made["id"]).status_code == 403
    assert _state(conn)["status"] == "checked"
    sid, ours = rows.a_member_of_staff(conn)
    cls = rows.a_class(conn, f"Held {str(sid)[:8]}", band=studio_rows.GRADE)
    grant(conn, rows.tenant(conn), sid, "class_teacher", settings.school_today(conn), "test", class_id=cls)
    assert _lesson(client, ours, made["id"]).json()["lesson"]["signing"]["can_sign"] is True
    assert _sign(client, ours, made["id"]).status_code == 200
    assert _state(conn)["status"] == "signed"


def test_a_line_that_is_not_there_is_refused_in_words(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _rules(conn, True)
    got = _fix(client, email, made["id"], {"part": "engage", "line": 3, "text": "x"})
    assert got.status_code == 400, got.text
    assert "has no line 3" in got.json()["detail"]
