"""#1394, held by the database: a subject sheet's version keeps its words (never updated, deleted or emptied), only
`active` moves, at most one version is active a school, subject and purpose, and the website only reads."""

import os

import psycopg
import pytest

from engine.core import db

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

WHERE = " where tenant_id = %s and purpose = 'h.sheet' and subject = 'HST' and version = 1"


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def school(conn):
    t = conn.execute("insert into tenant (slug, name) values ('h1394', 'H1394') returning id").fetchone()[
        "id"
    ]
    conn.execute("insert into subject (tenant_id, code, name) values (%s, 'HST', 'A held subject')", (t,))
    for v, active in ((1, True), (2, False)):
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " values (%s, 'h.sheet', 'HST', %s, %s, %s)",
            (t, v, f"words of version {v}", active),
        )
    return t


@pytest.mark.parametrize(
    "change",
    [
        "update prompt_sheet set text = 'other words'" + WHERE,
        "update prompt_sheet set version = 3" + WHERE,
        "update prompt_sheet set purpose = 'h.other'" + WHERE,
        "update prompt_sheet set made_by = null, text = text || '.'" + WHERE,
        "delete from prompt_sheet" + WHERE,
    ],
)
def test_a_sheet_version_is_never_rewritten_or_deleted(conn, school, change):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute(change, (school,))


def test_the_table_is_never_emptied(conn, school):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute("truncate prompt_sheet")


def test_only_active_moves_and_one_version_is_active_at_a_time(conn, school):
    conn.execute("update prompt_sheet set active = false" + WHERE, (school,))
    conn.execute("update prompt_sheet set active = true where tenant_id = %s and version = 2", (school,))
    got = conn.execute(
        "select version, text from prompt_sheet where tenant_id = %s and active", (school,)
    ).fetchall()
    assert [(r["version"], r["text"]) for r in got] == [(2, "words of version 2")]
    conn.execute("savepoint s")
    with pytest.raises(psycopg.errors.UniqueViolation):
        conn.execute("update prompt_sheet set active = true" + WHERE, (school,))
    conn.execute("rollback to savepoint s")
    with pytest.raises(psycopg.errors.UniqueViolation):
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " values (%s, 'h.sheet', 'HST', 3, 'a third', true)",
            (school,),
        )


def _may(conn, role: str, what: str) -> bool:
    return conn.execute("select has_table_privilege(%s, 'prompt_sheet', %s) as ok", (role, what)).fetchone()[
        "ok"
    ]


def test_the_website_only_reads_sheets(conn):
    assert _may(conn, "app_web", "select")
    assert not any(_may(conn, "app_web", w) for w in ("insert", "update", "delete", "truncate"))


def test_as_the_engine_active_moves_and_the_words_are_refused(conn, school):
    """The engine's grant reaches the whole row; the trigger, not the grant, keeps a version's words."""
    conn.execute("set local role app_engine")
    conn.execute("update prompt_sheet set active = false" + WHERE, (school,))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute("update prompt_sheet set text = 'other words'" + WHERE, (school,))
