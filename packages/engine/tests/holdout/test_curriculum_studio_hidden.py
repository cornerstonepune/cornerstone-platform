"""ADR 0211, held by the database: the fix log is append-only (a fix is never changed or deleted), and the chain and the
builds of what is live are seeded once, however often the load runs."""

import os

import psycopg
import pytest

from engine.core import db
from engine.curriculum import studio, studio_fix
from tests import rows, studio_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _a_fix(conn):
    made = studio_rows.a_build(conn)
    return studio_fix.record_fix(
        conn,
        rows.tenant(conn),
        build_id=made["id"],
        step_key="objectives",
        target_table="learning_objective",
        target_key="TST-LO-1",
        kind="answer",
        before={"title": "a"},
        after={"title": "b"},
        by=made["staff"],
    )


@pytest.mark.parametrize(
    "change",
    [
        'update curriculum_fix set after = \'{"title": "c"}\' where id = %s',
        "delete from curriculum_fix where id = %s",
    ],
)
def test_a_recorded_fix_is_never_changed_or_deleted(conn, change):
    fix = _a_fix(conn)
    with pytest.raises(psycopg.errors.RaiseException, match="append-only"):
        conn.execute(change, (fix,))


def test_the_load_run_twice_keeps_one_chain_and_one_maths_build_a_grade(conn):
    t = rows.tenant(conn)
    conn.execute("select curriculum_studio_begins(%s)", (t,))
    conn.execute("select curriculum_studio_begins(%s)", (t,))
    maths = [
        (b["grade"], len(b["steps"])) for b in studio.builds(conn, t) if b["source_ref"] == "CAM-PRI-MAT-0096"
    ]
    assert maths == [("G1", 12), ("G2", 12), ("G3", 12), ("G4", 12)]


def _may(conn, role: str, table: str, what: str) -> bool:
    return conn.execute("select has_table_privilege(%s, %s, %s) as ok", (role, table, what)).fetchone()["ok"]


def test_the_fix_log_is_a_ledger_neither_service_may_change_or_empty(conn):
    """H1: the fix log is guarded as every ledger is (`internal.forbid_change`), so `apply_conventions` takes update,
    delete and truncate from both services."""
    for role in ("app_web", "app_engine"):
        assert not any(_may(conn, role, "curriculum_fix", w) for w in ("update", "delete", "truncate")), role


def test_only_the_engine_writes_the_chain_the_builds_and_the_fix_log(conn):
    """H2: the website reads the Studio's tables and writes none of them; the engine writes."""
    for table in ("curriculum_step", "curriculum_build", "curriculum_fix"):
        assert _may(conn, "app_web", table, "select"), table
        assert not any(_may(conn, "app_web", table, w) for w in ("insert", "update", "delete")), table
        assert _may(conn, "app_engine", table, "insert"), table


def test_a_fix_cannot_name_another_schools_build(conn):
    made = studio_rows.a_build(conn)
    other = conn.execute(
        "insert into tenant (slug, name) values ('studio-other', 'Another school') returning id"
    ).fetchone()["id"]
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        conn.execute(
            'insert into curriculum_fix (tenant_id, build_id, step_key, target_table, target_key, kind, "by")'
            " select %s, %s, 'objectives', 'learning_objective', 'TST-LO-1', 'answer', %s",
            (other, made["id"], made["staff"]),
        )
