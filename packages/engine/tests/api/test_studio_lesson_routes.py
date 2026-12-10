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
        json={
            "actor": email,
            "build": build,
            "step": "lessons",
            "kind": "answer",
            "key": code,
            "change": change,
        },
    )


def test_a_line_edited_in_place_changes_the_lesson_and_joins_the_fix_log_with_the_version_that_made_it(
    engine,
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    sid, email = _person(conn)
    got = _fix(client, email, made["id"], {"part": "engage", "line": 2, "text": "Engage two, as a game"})
    assert got.status_code == 200, got.text
    lesson = _lesson(client, email, made["id"]).json()["lesson"]
    assert lesson["parts"][0]["steps"] == ["Engage one", "Engage two, as a game"]
    fix = conn.execute(
        'select step_key, target_table, target_key, kind, before, after, prompt_version, "by" from curriculum_fix'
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
    assert (
        _fix(client, email, made["id"], {"part": "outcome", "text": "The child can add ones."}).status_code
        == 200
    )
    assert (
        _fix(client, email, made["id"], {"part": "response", "text": "Show it with rods."}).status_code == 200
    )
    lesson = _lesson(client, email, made["id"]).json()["lesson"]
    assert (lesson["outcome"], lesson["response"]) == ("The child can add ones.", "Show it with rods.")


def test_a_line_that_is_not_there_a_blank_line_and_a_live_lesson_are_refused_and_nothing_is_logged(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _person(conn)
    assert _fix(client, email, made["id"], {"part": "engage", "line": 3, "text": "x"}).status_code == 400
    assert _fix(client, email, made["id"], {"part": "engage", "line": 1, "text": "  "}).status_code == 400
    assert _fix(client, email, made["id"], {"part": "intro", "line": 1, "text": "x"}).status_code == 400
    live = _fix(client, email, made["id"], {"part": "engage", "line": 1, "text": "x"}, code="TST-L3")
    assert live.status_code == 409
    assert "live" in live.json()["detail"]
    assert (
        conn.execute(
            "select count(*) as n from curriculum_fix where build_id = %s", (made["id"],)
        ).fetchone()["n"]
        == 0
    )


def _rules(conn, flag):
    """ADR 0200's setting `flag` and a named maths signer of the test's own: (their id, their email)."""
    t = rows.tenant(conn)
    sid, email = _person(conn)
    settings.put(conn, FLAG, flag, tenant=t)
    settings.put(conn, "curriculum.signer.NUM", str(sid), tenant=t)
    return sid, email


def _sign(client, email, build, code="TST-L2", version=1, seen=None):
    """Sign as the page does: with the version and the fingerprint it read (read now unless the test kept an older one)."""
    if seen is None:
        page = _lesson(client, email, build, code)
        seen = page.json()["lesson"]["signing"]["seen"] if page.status_code == 200 else ""
    return client.post(
        "/studio/lessons/sign",
        headers=H,
        json={"actor": email, "build": build, "lesson": code, "version": version, "seen": seen},
    )


def _state(conn, code="TST-L2"):
    return dict(
        conn.execute(
            "select status, pre_educator, signed_by, signed_at is not null as dated, countersigned_by from lesson"
            " where tenant_id = %s and code = %s",
            (rows.tenant(conn), code),
        ).fetchone()
    )


def _checked(conn, code="TST-L1"):
    conn.execute(
        "update lesson set status = 'checked', checked_by = 'skill.lesson.validate v1' where tenant_id = %s and code = %s",
        (rows.tenant(conn), code),
    )


def test_before_educators_the_maths_signer_signs_one_lesson_live_marked_pre_educator_and_no_other(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _checked(conn)  # a second checked lesson in the same grade: signing one must not sign it
    signer, email = _rules(conn, True)
    page = _lesson(client, email, made["id"]).json()["lesson"]["signing"]
    assert (page["mode"], page["signer"], page["next"], page["can_sign"], page["version"]) == (
        "pre_educator",
        str(signer),
        "sign",
        True,
        1,
    )
    got = _sign(client, email, made["id"])
    assert got.status_code == 200, got.text
    assert _state(conn) == {
        "status": "live",
        "pre_educator": True,
        "signed_by": signer,
        "dated": True,
        "countersigned_by": None,
    }
    assert _state(conn, "TST-L1")["status"] == "checked"


def test_before_educators_anyone_but_the_named_signer_is_refused_and_nothing_is_written(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _rules(conn, True)
    _, lead = _person(conn)
    assert _lesson(client, lead, made["id"]).json()["lesson"]["signing"]["can_sign"] is False
    refused = _sign(client, lead, made["id"])
    assert refused.status_code == 403
    assert _state(conn)["status"] == "checked"


def test_with_the_setting_off_an_educator_signs_then_the_signer_countersigns_and_only_then_it_is_live(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    signer, signer_email = _rules(conn, False)
    educator, educator_email = rows.a_member_of_staff(
        conn
    )  # an educator of a class of the lesson's grade (ADR 0200 item 4)
    cls = rows.a_class(conn, f"Countersign {str(educator)[:8]}", band=studio_rows.GRADE)
    grant(
        conn, rows.tenant(conn), educator, "class_teacher", settings.school_today(conn), "test", class_id=cls
    )
    page = _lesson(client, educator_email, made["id"]).json()["lesson"]["signing"]
    assert (page["mode"], page["next"], page["can_sign"]) == ("educator_then_countersign", "sign", True)
    # the signer may not countersign what nobody has signed, nor sign first and countersign themselves
    assert _sign(client, signer_email, made["id"]).status_code == 403
    assert _sign(client, educator_email, made["id"]).status_code == 200
    assert _state(conn) == {
        "status": "signed",
        "pre_educator": False,
        "signed_by": educator,
        "dated": True,
        "countersigned_by": None,
    }
    page = _lesson(client, signer_email, made["id"]).json()["lesson"]["signing"]
    assert (page["next"], page["can_sign"], page["signed_by"]) == ("countersign", True, str(educator))
    other, other_email = _person(conn)
    assert _sign(client, other_email, made["id"]).status_code == 403
    assert _sign(client, signer_email, made["id"]).status_code == 200
    assert _state(conn) == {
        "status": "live",
        "pre_educator": False,
        "signed_by": educator,
        "dated": True,
        "countersigned_by": signer,
    }


def test_a_signature_names_the_version_read_so_a_lesson_changed_since_is_refused(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _rules(conn, True)
    read = _lesson(client, email, made["id"]).json()["lesson"]["signing"]
    # changed by another door than the Studio (a rerun, the workflow): no fix row, so only the fingerprint shows it
    conn.execute(
        "update lesson set as_made = coalesce(as_made, '{}'::jsonb) || '{\"rerun\": true}' where tenant_id = %s and code = 'TST-L2'",
        (rows.tenant(conn),),
    )
    stale = _sign(client, email, made["id"], version=read["version"], seen=read["seen"])
    assert stale.status_code == 409
    assert _state(conn)["status"] == "checked"
    assert _sign(client, email, made["id"], version=read["version"]).status_code == 200


def test_a_draft_and_a_live_lesson_are_not_signed(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _rules(conn, True)
    assert _sign(client, email, made["id"], "TST-L1").status_code == 409  # a draft: not past the checker
    assert _sign(client, email, made["id"], "TST-L3").status_code == 409
    assert _lesson(client, email, made["id"], "TST-L1").json()["lesson"]["signing"]["next"] is None


def test_there_is_no_route_that_signs_more_than_one_lesson(engine):
    client, _ = engine
    paths = {p for p in client.app.openapi()["paths"] if "sign" in p and "studio" in p}
    assert paths == {"/studio/lessons/sign"}


def _checks(client, email, build, code="TST-L2"):
    return {c["name"]: c for c in _lesson(client, email, build, code).json()["lesson"]["checks"]}


def test_code_checks_the_lesson_as_it_stands_and_a_wrong_sum_or_the_book_in_engage_shows_at_once(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _written(conn)
    _, email = _person(conn)
    checks = _checks(client, email, made["id"])
    assert {k: c["ok"] for k, c in checks.items()} == {
        "Engage, Understand, Connect in order": True,
        "Minutes add up": True,
        "No book before Connect": True,
        "Sums worked out by code": True,
        "The school's words": True,
    }
    assert checks["Sums worked out by code"]["says"] == "1 of 1 worked sums correct"
    _fix(client, email, made["id"], {"part": "understand", "line": 1, "text": "Build 23 + 4 = 28 with rods"})
    _fix(client, email, made["id"], {"part": "engage", "line": 1, "text": "Open the textbook"})
    _fix(client, email, made["id"], {"part": "connect", "line": 1, "text": "The teacher asks"})
    checks = _checks(client, email, made["id"])
    assert (checks["Sums worked out by code"]["ok"], checks["Sums worked out by code"]["says"]) == (
        False,
        "'23 + 4 = 28' is wrong",
    )
    assert (checks["No book before Connect"]["ok"], checks["No book before Connect"]["says"]) == (
        False,
        "Engage names 'textbook'",
    )
    assert (checks["The school's words"]["ok"], checks["The school's words"]["says"]) == (
        False,
        "'teacher': the school says 'educator'",
    )


def test_the_checkers_note_shows_on_a_checked_lesson_and_a_draft_has_none(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _person(conn)
    checked = _lesson(client, email, made["id"]).json()["lesson"]["checker"]
    assert checked == {"by": "skill.lesson.validate v1"}  # no note is stored, so none is shown
    assert _lesson(client, email, made["id"], "TST-L1").json()["lesson"]["checker"] is None


def _questions(conn, lo, levels):
    """Live questions of objective `lo` through one kind of its own (skill set TST-Q-SET, template TST-Q.T), `levels` a
    list of (difficulty, count); the first of each level asks `<n> + 1 = ?`."""
    t = rows.tenant(conn)
    who, _ = rows.a_member_of_staff(conn)
    conn.execute(
        "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor)"
        " values (%s, 'TST-Q-SET', 'TST-Q-RUNG', 'Q', 'x', '{}', %s, 'x')",
        (t, studio_rows.GRADE),
    )
    conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by,"
        " signed_by, signed_at) values (%s, 'TST-Q-SET', 'TST-Q.T', %s, 'live', 'code', 'checker', %s, now())",
        (t, lo, who),
    )
    for level, n in levels:
        for k in range(n):
            conn.execute(
                "insert into item (tenant_id, item_key, template, rung_code, signal, fmt, spec, responses,"
                " skill_set_code, difficulty) values (%s, %s, 'TST-Q.T', 'TST-Q-RUNG', 'Procedural', 'bare_sum', %s,"
                " '[]', 'TST-Q-SET', %s)",
                (t, f"tst/q/{level}/{k}", json.dumps({"op": "+", "a": 10 * (len(level)) + k, "b": 1}), level),
            )


def test_the_questions_of_the_lessons_objective_show_at_each_level_with_an_example(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _questions(conn, "TST-LO-2", [("Easy", 2), ("Hard", 1)])
    _, email = _person(conn)
    levels = _lesson(client, email, made["id"]).json()["lesson"]["questions"]
    assert levels == [
        {"level": "Easy", "count": 2, "example": "40 + 1 = ?"},
        {"level": "Medium", "count": 0, "example": None},
        {"level": "Hard", "count": 1, "example": "40 + 1 = ?"},
        {"level": "Advance", "count": 0, "example": None},
    ]


def test_lessons_waiting_for_the_signer_come_oldest_first_with_the_one_before_and_after(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _checked(conn)
    conn.execute(
        "update lesson set created_at = now() - interval '3 days' where tenant_id = %s and code = 'TST-L1'",
        (rows.tenant(conn),),
    )
    _, email = _rules(conn, True)
    queue = _lesson(client, email, made["id"]).json()["lesson"]["queue"]
    assert queue == {"waiting": 2, "at": 2, "oldest_days": 3, "previous": "TST-L1", "next": None}
    first = _lesson(client, email, made["id"], "TST-L1").json()["lesson"]["queue"]
    assert (first["at"], first["previous"], first["next"]) == (1, None, "TST-L2")
    assert _lesson(client, email, made["id"], "TST-L3").json()["lesson"]["queue"]["at"] is None
