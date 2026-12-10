"""Batch commands yield to the website's pages on live (ADR 0215, engine/core/quiet.py)."""

import pytest

from engine.core import db, quiet


def test_only_a_database_on_another_machine_is_waited_on():
    assert not quiet.remote("postgresql://postgres:postgres@127.0.0.1:54329/postgres")
    assert not quiet.remote("postgresql://postgres@localhost/db")
    assert quiet.remote("postgresql://u:p@aws-0-ap-south-1.pooler.supabase.com:5432/postgres")


def test_a_quiet_database_is_not_busy():
    with db.connect() as conn:
        is_busy, said = quiet.busy(conn)
    assert not is_busy and "other statements running" in said


def _clock(sleeps: list[float]):
    return lambda: sum(sleeps)


def test_a_busy_database_is_waited_on_until_it_is_quiet(monkeypatch: pytest.MonkeyPatch):
    answers = iter([(True, "busy"), (True, "busy"), (False, "quiet")])
    monkeypatch.setattr(quiet, "busy", lambda conn: next(answers))
    sleeps: list[float] = []
    with db.connect() as conn:
        waited = quiet.wait_for_quiet(conn, sleep=sleeps.append, clock=_clock(sleeps))
    assert sleeps == [quiet.PAUSE_SECONDS, quiet.PAUSE_SECONDS] and waited == 2 * quiet.PAUSE_SECONDS


def test_it_runs_anyway_after_the_longest_wait(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(quiet, "busy", lambda conn: (True, "busy"))
    sleeps: list[float] = []
    with db.connect() as conn:
        waited = quiet.wait_for_quiet(conn, sleep=sleeps.append, clock=_clock(sleeps))
    assert waited >= quiet.MAX_WAIT_SECONDS and len(sleeps) == quiet.MAX_WAIT_SECONDS // quiet.PAUSE_SECONDS
