"""The live watch says when the database itself is slow (10 Dec 2026: every page failed for half an hour, the watch said
nothing). The limits are threshold rows; a limit no read can meet stands for a starved database, one no read can miss
for a calm one."""

import os

import pytest

from engine.checks import watch
from engine.core import db, settings

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def test_a_slow_read_is_a_problem_in_times_only(conn):
    lines = watch.database_slow(conn, {"watch.db_slow_ms": -1, "watch.long_statement_seconds": 10**6})
    assert (
        len(lines) == 1 and lines[0].startswith("the database took ") and lines[0].endswith("more than -1 ms")
    )


def test_a_calm_database_is_no_problem(conn):
    assert watch.database_slow(conn, {"watch.db_slow_ms": 10**6, "watch.long_statement_seconds": 10**6}) == []


def test_the_watch_reads_its_limits_from_the_seeded_rows(conn):
    limits = {f"watch.{k}": v for k, v in settings.numbers(conn, "watch.").items()}
    assert "watch.db_slow_ms" in limits and "watch.long_statement_seconds" in limits
