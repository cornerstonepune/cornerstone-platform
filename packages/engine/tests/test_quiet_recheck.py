"""A batch command on live looks again while it runs, not only at the start (ADR 0215, engine/core/quiet.py)."""

import pytest
from psycopg.rows import dict_row

from engine.core import db, quiet


def test_a_batch_connection_looks_first_then_every_recheck(monkeypatch: pytest.MonkeyPatch):
    now = [1000.0]
    looks: list[float] = []
    monkeypatch.setattr(quiet.time, "monotonic", lambda: now[0])
    monkeypatch.setattr(quiet, "wait_for_quiet", lambda conn: looks.append(now[0]) or 0.0)
    with quiet.Yielding.connect(db.dsn(), row_factory=dict_row) as conn:
        conn.execute("select 1")
        conn.execute("select 2")
        now[0] += quiet.RECHECK_SECONDS - 1
        conn.execute("select 3")
        now[0] += 2
        conn.execute("select 4")
    assert looks == [1000.0, 1000.0 + quiet.RECHECK_SECONDS + 1]


def test_inside_a_transaction_it_keeps_the_work_and_waits_less(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(quiet, "busy", lambda conn: (True, "busy"))
    sleeps: list[float] = []
    with db.connect() as conn:
        conn.execute("create temp table kept (n int)")
        conn.execute("insert into kept values (1)")
        waited = quiet.wait_for_quiet(conn, sleep=sleeps.append, clock=lambda: sum(sleeps))
        assert db.one(conn, "select count(*) as n from kept")["n"] == 1
    assert quiet.IN_TRANSACTION_WAIT_SECONDS <= waited < quiet.MAX_WAIT_SECONDS


def test_the_check_reads_the_database_inside_a_transaction():
    with db.connect() as conn:
        conn.execute("select 1")
        is_busy, said = quiet.busy(conn)
    assert not is_busy and "other statements running" in said
