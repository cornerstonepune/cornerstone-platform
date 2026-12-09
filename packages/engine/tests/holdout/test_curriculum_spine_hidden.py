"""ADR 0195, goalposts A5 and A2, held by the database: a live curriculum row with no maker, checker and signer is refused,
a checker may not be its maker, a lesson is Engage → Understand → Connect and never opens with the book, and one kind of
question leads to one objective. Each case tries to write what must be refused."""

import json
import os
import uuid

import psycopg
import pytest

from engine.core import db

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PART = {"steps": [{"say": "a step"}]}


@pytest.fixture
def c():
    with db.connect() as conn:
        t = conn.execute(
            "insert into tenant (slug, name) values (%s, 'Spine') returning id",
            (f"sp-{uuid.uuid4().hex[:8]}",),
        ).fetchone()["id"]
        camp = conn.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
        staff = conn.execute(
            "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, camp)
        ).fetchone()["id"]
        conn.execute(
            "insert into subject (tenant_id, code, name) select %s, code, name from subject where code = 'NUM' limit 1",
            (t,),
        )
        conn.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
            " values (%s, 'LO-S1', 'G1', 'Maths', 'NUM', 'Numbers', 'counts to 20', 'Procedural')",
            (t,),
        )
        conn.execute(
            "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, made_by)"
            " values (%s, 'U-S1', 'NUM', 'G1', 1, 'Numbers', 'unit-order v1')",
            (t,),
        )
        yield conn, t, staff
        conn.rollback()


def _refused(conn, sql, args):
    conn.execute("savepoint s")
    with pytest.raises(psycopg.errors.CheckViolation):
        conn.execute(sql, args)
    conn.execute("rollback to savepoint s")


def test_a_unit_goes_live_only_checked_by_another_and_signed(c):
    conn, t, staff = c
    _refused(conn, "update curriculum_unit set status = 'live' where tenant_id = %s", (t,))
    _refused(
        conn,
        "update curriculum_unit set status = 'live', checked_by = 'unit-check v1' where tenant_id = %s",
        (t,),
    )
    _refused(conn, "update curriculum_unit set checked_by = made_by where tenant_id = %s", (t,))
    _refused(conn, "update curriculum_unit set checked_by = ' UNIT-ORDER v1 ' where tenant_id = %s", (t,))
    _refused(conn, "update curriculum_unit set checked_by = ' ' where tenant_id = %s", (t,))
    conn.execute(
        "update curriculum_unit set status = 'live', checked_by = 'unit-check v1', signed_by = %s, signed_at = now()"
        " where tenant_id = %s",
        (staff, t),
    )


def _lesson(conn, t, staff, engage=None, understand=None, status="draft", counter=None):
    """A lesson signed by `staff`; countersigned by `counter` when given."""
    return conn.execute(
        "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand,"
        " connect, minutes, as_made, status, made_by, checked_by, signed_by, signed_at, countersigned_by,"
        " countersigned_at) values (%s, %s, 'U-S1', 'LO-S1', 1, 'Beads', 'counts', 'game', %s, %s, %s, 35, '{}', %s,"
        " 'lesson-write v1', 'lesson-check v1', %s, now(), %s, %s)",
        (
            t,
            f"L-{uuid.uuid4().hex[:6]}",
            json.dumps(engage or {**PART, "minutes": 4}),
            json.dumps(understand or PART),
            json.dumps(PART),
            status,
            staff,
            counter,
            None if counter is None else conn.execute("select now() as n").fetchone()["n"],
        ),
    )


def test_a_lesson_never_opens_with_the_book_and_keeps_its_three_parts(c):
    conn, t, staff = c
    _lesson(conn, t, staff)
    for engage in (
        {"steps": [{"say": "open the book", "book_page": 12}], "minutes": 4},
        {**PART, "minutes": 4, "book_page": 12},
        {**PART, "minutes": 9},
        {"steps": [], "minutes": 4},
        {**PART},  # no minutes at all
        {"steps": [{"say": "look", "materials": [{"book_page": 7}]}], "minutes": 4},  # a page nested deeper
    ):
        conn.execute("savepoint s")
        with pytest.raises(psycopg.errors.CheckViolation):
            _lesson(conn, t, staff, engage=engage)
        conn.execute("rollback to savepoint s")
    conn.execute("savepoint s")
    with pytest.raises(psycopg.errors.CheckViolation):
        _lesson(conn, t, staff, understand={"steps": [{"say": "read", "book_page": 3}]})
    conn.execute("rollback to savepoint s")


def test_a_lesson_is_live_only_countersigned(c):
    conn, t, staff = c
    conn.execute("savepoint s")
    with pytest.raises(psycopg.errors.CheckViolation):
        _lesson(conn, t, staff, status="live")
    conn.execute("rollback to savepoint s")
    camp = conn.execute("select campus_id from staff where id = %s", (staff,)).fetchone()["campus_id"]
    signer = conn.execute(
        "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, camp)
    ).fetchone()["id"]
    _lesson(conn, t, staff, status="live", counter=signer)


def test_one_kind_of_question_leads_to_one_objective(c):
    conn, t, staff = c
    sql = (
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, made_by) values"
        " (%s, 'SS-1', 'tpl', 'LO-S1', 'code')"
    )
    conn.execute(sql, (t,))
    conn.execute("savepoint s")
    with pytest.raises(psycopg.errors.UniqueViolation):
        conn.execute(sql, (t,))
    conn.execute("rollback to savepoint s")
    _refused(conn, "update question_objective set status = 'live' where tenant_id = %s", (t,))


def test_the_educator_who_signs_a_lesson_does_not_countersign_it(c):
    conn, t, staff = c
    conn.execute("savepoint s")
    with pytest.raises(psycopg.errors.CheckViolation):
        _lesson(conn, t, staff, status="live", counter=staff)  # signed and countersigned by the same person
    conn.execute("rollback to savepoint s")
