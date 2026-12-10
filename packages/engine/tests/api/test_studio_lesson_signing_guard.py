"""Signing one lesson in the Studio, round 2 of the review (#1396, ADR 0200, ADR 0211): a signature that writes nothing is
refused, never reported done; the page's version catches ANY change to the lesson since it was read (a change made outside
the Studio too), and the version signed is kept with who signed and when (`change_log`). A missing line is refused in words.
The rows are tests/studio_rows.py's; the website's calls run on the test's own transaction, rolled back."""

import os

import pytest

from engine.core import history, settings
from engine.core.staff_write import grant
from tests import rows, studio_rows
from tests.api.test_studio_lesson_routes import _fix, _lesson, _rules, _sign, _state
from tests.api.test_studio_lesson_routes import engine as engine  # the lesson routes' fixture

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _seen(client, email, build, code="TST-L2"):
    return _lesson(client, email, build, code).json()["lesson"]["signing"]


def _sign_seen(client, email, build, signing, code="TST-L2"):
    return client.post(
        "/studio/lessons/sign",
        headers={"X-Engine-Key": "test-engine-key"},
        json={
            "actor": email,
            "build": build,
            "lesson": code,
            "version": signing["version"],
            "seen": signing["seen"],
        },
    )


def test_a_signature_that_writes_nothing_is_refused_not_reported_done(engine):
    """A lesson marked checked with no checker on it is not signed by the guarded update; the route says so (409)."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _rules(conn, True)
    conn.execute(
        "update lesson set checked_by = null where tenant_id = %s and code = 'TST-L2'", (rows.tenant(conn),)
    )
    got = _sign(client, email, made["id"])
    assert got.status_code == 409, got.text
    assert "not signed" in got.json()["detail"]
    assert _state(conn)["status"] == "checked"


def test_an_educators_signature_that_writes_nothing_is_refused_too(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _rules(conn, False)
    sid, educator = rows.a_member_of_staff(conn)  # an educator of a class of the lesson's grade
    cls = rows.a_class(conn, f"Guard {str(sid)[:8]}", band=studio_rows.GRADE)
    grant(conn, rows.tenant(conn), sid, "class_teacher", settings.school_today(conn), "test", class_id=cls)
    conn.execute(
        "update lesson set checked_by = null where tenant_id = %s and code = 'TST-L2'", (rows.tenant(conn),)
    )
    got = _sign(client, educator, made["id"])
    assert got.status_code == 409, got.text
    assert _state(conn)["status"] == "checked"


def test_a_change_made_outside_the_studio_since_the_page_was_read_refuses_the_signature(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _rules(conn, True)
    read = _seen(client, email, made["id"])
    assert isinstance(read["seen"], str) and read["seen"]
    conn.execute(
        "update lesson set outcome = 'Changed by hand' where tenant_id = %s and code = 'TST-L2'",
        (rows.tenant(conn),),
    )
    stale = _sign_seen(client, email, made["id"], read)
    assert stale.status_code == 409, stale.text
    assert "changed" in stale.json()["detail"]
    assert _state(conn)["status"] == "checked"
    assert _sign_seen(client, email, made["id"], _seen(client, email, made["id"])).status_code == 200


def test_the_version_signed_is_kept_with_who_signed_and_when(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    signer, email = _rules(conn, True)
    read = _seen(client, email, made["id"])
    assert _sign_seen(client, email, made["id"], read).status_code == 200
    kept = [c for c in history.of(conn, "lesson", "TST-L2", rows.tenant(conn)) if c["op"] == "sign"]
    assert len(kept) == 1
    assert kept[0]["staff_id"] == signer and kept[0]["at"] is not None
    assert kept[0]["after"]["version"] == read["version"]
    assert kept[0]["after"]["seen"] == read["seen"]
    assert kept[0]["after"]["status"] == "live"


def test_a_line_of_a_part_named_without_its_number_is_refused_in_words(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _rules(conn, True)
    got = _fix(client, email, made["id"], {"part": "engage", "text": "New words"})
    assert got.status_code == 400, got.text
    assert "None" not in got.json()["detail"]
    assert "which line" in got.json()["detail"]
