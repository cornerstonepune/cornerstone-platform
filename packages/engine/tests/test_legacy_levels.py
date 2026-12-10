"""Nimish, 10 Dec: every old paper's question gets a level, marked as an estimate (`w3_read/legacy_levels.py`)."""

import json
import os
from collections import Counter

import pytest

from engine.core import db
from engine.w3_read import legacy_levels as L
from engine.w3_read.legacy import where_they_go

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs the local copy (bin/testdb)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def test_a_sum_is_levelled_by_its_numbers_and_other_kinds_as_the_bank_levels_them(conn):
    where = where_they_go(conn)
    _, rule = L.level_of({"kind": "bare", "op": "+", "a": 3, "b": 4}, "ADD.1D1D", where, {})
    assert rule == "numbers"
    learnt = {
        ("word", "S", "Easy"): Counter({"Medium": 3, "Advance": 1}),
        ("word", "S"): Counter({"Hard": 9}),
        ("word",): Counter({"Advance": 1}),
    }
    assert L.level_of({"kind": "word", "op": "+", "a": 3, "b": 4}, "S", where, learnt)[0] in (
        "Medium",
        "Hard",
    )
    assert L.level_of({"kind": "word", "question": "x"}, "S", where, learnt) == ("Hard", "bank:skill:word")
    assert L.level_of({"kind": "word", "question": "x"}, "T", where, learnt) == ("Advance", "bank:kind:word")
    assert L.level_of({"kind": "missing", "question": "47 + ___ = 100"}, "T", where, {}) == (
        "Advance",
        "default:missing",
    )
    assert L.level_of({"kind": "bare", "question": "What is the value of the digit 7?"}, "T", where, {}) == (
        "Medium",
        "kind:bare",
    )


def test_apply_sets_only_missing_levels_and_marks_them(conn):
    t = conn.execute("select id from tenant order by created_at limit 1").fetchone()["id"]
    rung = conn.execute("select rung_code from skill where rung_code is not null limit 1").fetchone()[
        "rung_code"
    ]
    ids = []
    for key, level in (("legacy/U-LL/1", None), ("legacy/U-LL/2", "Easy")):
        ids.append(
            conn.execute(
                "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, stem, spec,"
                " responses, source, status, difficulty) values (%s, %s, 'legacy', %s, '{}', 'Procedural', 'legacy_bare',"
                " '3 + 4 =', %s, '[]', 'legacy', 'active', %s) returning id",
                (t, key, rung, json.dumps({"kind": "word", "op": "+", "a": 3, "b": 4}), level),
            ).fetchone()["id"]
        )
    rows = [r for r in L.plan(conn) if r["id"] in ids]
    assert [r["id"] for r in rows] == [ids[0]], "a question that has a level is not planned"
    assert L.apply(conn, rows) == 1
    got = conn.execute("select difficulty, tags from item where id = %s", (ids[0],)).fetchone()
    assert (
        got["difficulty"] in ("Easy", "Medium", "Hard", "Advance") and got["tags"]["level_by"] == "estimate"
    )
    assert (
        conn.execute("select difficulty from item where id = %s", (ids[1],)).fetchone()["difficulty"]
        == "Easy"
    )


def test_check_scores_the_rules_on_the_bank(conn):
    agree = L.check(conn)
    assert sum(agree.values()) > 0
