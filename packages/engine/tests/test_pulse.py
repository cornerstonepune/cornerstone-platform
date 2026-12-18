"""Live's pulse (engine/checks/pulse.py): a sample is times and counts, files keep KEEP_DAYS days, slots fold."""

import datetime as dt
import json
import os

import pytest

from engine.api import request_log
from engine.checks import pulse
from engine.core import db


@pytest.fixture
def conn():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("needs DATABASE_URL (see .env.example)")
    with db.connect() as c:
        yield c
        c.rollback()


def test_sample_is_times_and_counts(conn):
    line = pulse.sample(conn, None, [10, 20, 30, 400])
    assert line["db_ms"] >= 0 and line["conns"] >= 1 and line["max_conns"] > 0
    assert line["engine_n"] == 4 and line["engine_p50"] == 25 and line["engine_p95"] >= 30
    assert "web_ms" not in line  # no website named: not asked
    assert all(isinstance(v, (int, float, str, type(None))) for v in line.values())


def test_files_keep_their_days_and_read_back(tmp_path):
    today = dt.date(2026, 12, 17)
    old = today - dt.timedelta(days=pulse.KEEP_DAYS + 1)
    (tmp_path / f"{old.isoformat()}.jsonl").write_text(json.dumps({"at": f"{old}T10:00:00Z"}) + "\n")
    pulse.write({"at": "2026-12-17T10:00:00Z", "db_ms": 5}, tmp_path, today)
    pulse.write({"at": "2026-12-17T10:01:00Z", "db_ms": 7}, tmp_path, today)
    (tmp_path / "2026-12-17.jsonl").open("a").write('{"at": "2026-12-17T10:0')  # cut short mid-write
    assert not (tmp_path / f"{old.isoformat()}.jsonl").exists()
    got = pulse.read(1, tmp_path, dt.datetime(2026, 12, 17, 10, 30, tzinfo=dt.UTC))
    assert [g["db_ms"] for g in got] == [5, 7]


def test_slots_fold_and_count_failures():
    s = [
        {
            "at": "2026-12-17T15:01:00Z",
            "db_ms": 5,
            "conns": 9,
            "longest_s": 0,
            "jobs": 0,
            "web_ms": 120,
            "web_ok": True,
        },
        {
            "at": "2026-12-17T15:02:00Z",
            "db_ms": 9000,
            "conns": 30,
            "longest_s": 14,
            "jobs": 2,
            "web_ms": 10000,
            "web_ok": False,
        },
        {"at": "2026-12-17T16:00:00Z", "db_ms": 4, "conns": 8, "longest_s": 0, "jobs": 0},
    ]
    hourly = pulse.buckets(s, 60)
    assert [h["at"] for h in hourly] == ["2026-12-17T15:00:00Z", "2026-12-17T16:00:00Z"]
    assert hourly[0]["web_failed"] == 1 and hourly[0]["db_max"] == 9000 and hourly[0]["conns_max"] == 30
    assert hourly[1]["web_p50"] is None


def test_drain_empties():
    request_log.drain()
    with request_log._times_lock:
        request_log._times.extend([1, 2])
    assert request_log.drain() == [1, 2] and request_log.drain() == []
