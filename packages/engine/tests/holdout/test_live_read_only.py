"""A check `loop scoreboard` or `loop board` runs with `--live` cannot write, even through Supabase's pooler (ADR 0146).

loop asks for read-only in PGOPTIONS; the pooler drops startup options, so `db.connect` says it again in SQL. Here the
pooler is played by an address with an empty `options`, which libpq sends instead of PGOPTIONS."""

import psycopg
import pytest

from engine.core import db

ASK = "-c default_transaction_read_only=on"
WRITE = "update tenant set slug = slug where false"  # refused when read-only; changes nothing when not


def through_pooler() -> str:
    url = db.dsn()
    return url + ("&" if "?" in url else "?") + "options="


def test_the_pooler_stand_in_drops_what_loop_asks(monkeypatch):
    monkeypatch.setenv("PGOPTIONS", ASK)
    with psycopg.connect(through_pooler()) as conn:
        assert conn.execute("show transaction_read_only").fetchone() == ("off",)


def test_a_write_through_a_live_check_connection_is_refused(monkeypatch):
    monkeypatch.setenv("PGOPTIONS", ASK)
    with db.connect(through_pooler()) as conn:
        assert conn.execute("show transaction_read_only").fetchone() == {"transaction_read_only": "on"}
        with pytest.raises(psycopg.errors.ReadOnlySqlTransaction):
            conn.execute(WRITE)


def test_without_the_ask_a_connection_still_writes(monkeypatch):
    monkeypatch.delenv("PGOPTIONS", raising=False)
    with db.connect(through_pooler()) as conn:
        conn.execute(WRITE)
        conn.rollback()


def test_ask_is_read_as_loop_writes_it():
    assert db.READ_ONLY_ASKED.search(ASK) and not db.READ_ONLY_ASKED.search(
        "-c default_transaction_read_only=off"
    )
