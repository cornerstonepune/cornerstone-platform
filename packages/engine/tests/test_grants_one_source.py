"""Issue 590: one access rule. The site's sign-in reads a person's classes and subjects from their open grants (the rule
the engine already uses); the `staff.classes` / `staff.subjects` columns the old staff editor wrote are dropped (ADR 0217).

Each test runs in a transaction that is rolled back, so the test database is as it was."""

import uuid
from contextlib import contextmanager
from pathlib import Path

import pytest

from engine.core import db
from tests import rows

MIGRATION = (
    Path(__file__).resolve().parents[3] / "supabase" / "migrations" / "20270126110000_grants_one_source.sql"
)
needs_db = pytest.mark.skipif(not db.dsn(), reason="needs DATABASE_URL")


@contextmanager
def school():
    with db.connect() as conn:
        rows.this_year(conn)
        try:
            yield conn
        finally:
            conn.rollback()


def a_class(conn, grade="G2"):
    t = rows.tenant(conn)
    campus = conn.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    year = rows.this_year(conn, t)
    label = f"T{uuid.uuid4().hex[:5]}"
    cid = conn.execute(
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
        " values (%s, %s, %s, %s, %s, %s) returning id",
        (t, campus, year, grade, label, label),
    ).fetchone()["id"]
    return cid, label


def grant(conn, person, role, class_id=None, subject=None, valid_from="2020-01-01", valid_to=None):
    conn.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, subject_code, valid_from,"
        " valid_to, granted_by) values (%s, %s, %s, %s, %s, %s, %s, 'test')",
        (rows.tenant(conn), person["ask_as"], role, class_id, subject, valid_from, valid_to),
    )


def person(conn, role="educator", classes=(), subjects=()):
    return rows.a_person(
        conn,
        f"{uuid.uuid4().hex[:8]}@example.test",
        role=role,
        classes=list(classes),
        subjects=list(subjects),
    )


def signs_in_with(conn, p):
    me = next(
        r
        for r in conn.execute("select * from public.staff_list(%s)", (db.tenant_slug(),)).fetchall()
        if r["id"] == uuid.UUID(p["ask_as"])
    )
    return sorted(me["classes"]), sorted(me["subjects"])


def run_migration(conn):
    """The migration's `staff_list` alone: its one-time backfill read `staff.classes` / `staff.subjects`, which are
    dropped (ADR 0217); it ran on live, where grants and the old columns agreed for every person (checked 11 Dec 2026)."""
    text = MIGRATION.read_text()
    conn.execute(text[: text.index("-- The grants an old entry implied")])


@needs_db
def test_the_sign_in_reads_classes_from_open_grants():
    with school() as conn:
        k, label = a_class(conn)
        p = person(conn)
        grant(conn, p, "class_teacher", k)
        run_migration(conn)
        # the grants are the only home of a person's classes: `staff.classes` / `staff.subjects` are gone (ADR 0217)
        assert signs_in_with(conn, p) == ([label], [])


@needs_db
def test_an_ended_or_not_yet_started_grant_gives_no_class():
    with school() as conn:
        a, _ = a_class(conn)
        b, _ = a_class(conn)
        p = person(conn)
        grant(conn, p, "assistant", a, valid_to="2020-02-01")
        grant(conn, p, "assistant", b, valid_from="2999-01-01")
        run_migration(conn)
        assert signs_in_with(conn, p) == ([], [])


@needs_db
def test_subjects_come_from_subject_grants_and_a_whole_class_grant_narrows_nothing():
    with school() as conn:
        a, la = a_class(conn)
        b, lb = a_class(conn)
        only = person(conn)
        grant(conn, only, "subject_educator", a, "NUM")
        both = person(conn)
        grant(conn, both, "subject_educator", a, "NUM")
        grant(
            conn, both, "assistant", b
        )  # all subjects of class b: the flat rule cannot say "NUM in a, all in b"
        run_migration(conn)
        assert signs_in_with(conn, only) == ([la], ["NUM"])
        assert signs_in_with(conn, both) == (sorted([la, lb]), [])


@needs_db
def test_a_coordinator_or_a_person_with_no_class_grant_signs_in_with_no_classes():
    with school() as conn:
        c = person(conn, role="coordinator")
        e = person(conn)
        run_migration(conn)
        assert signs_in_with(conn, c) == ([], [])
        assert signs_in_with(conn, e) == ([], [])


@needs_db
def test_a_coordinator_who_also_holds_a_class_grant_is_not_narrowed_by_it():
    """A coordinator sees every class (the rule `staff_sees` already has), so a class grant they also hold must not narrow
    the site for them; the same grant narrows an educator."""
    with school() as conn:
        k, label = a_class(conn)
        c, e = person(conn, role="coordinator"), person(conn)
        grant(conn, c, "assistant", k)
        grant(conn, e, "assistant", k)
        run_migration(conn)
        assert signs_in_with(conn, c) == ([], [])
        assert signs_in_with(conn, e)[0] == [label]
