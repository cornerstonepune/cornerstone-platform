"""ADR 0211, held by the database: the fix log is append-only (a fix is never changed or deleted), and the chain and the
builds of what is live are seeded once, however often the load runs."""

import os

import psycopg
import pytest

from engine.core import db
from engine.curriculum import studio
from tests import rows, studio_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _a_fix(conn):
    made = studio_rows.a_build(conn)
    return studio.record_fix(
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
