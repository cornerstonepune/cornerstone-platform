"""Hidden cases of the source loader (ADR 0129): words are never changed, re-ordering is a move not a new line, a row
no rule matches is listed, and a published list keeps its printed codes and parents."""

import hashlib
import os

import pytest

from engine.core import db
from engine.w1_bank import chain_sources
from tests.chain_grid import GRID, LAYOUT
from tests.rows import tenant

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def test_the_code_is_the_words_and_the_place():
    want = hashlib.sha256("Term 1 | Money | Recognising coins and notes".encode()).hexdigest()[:10]
    assert (
        chain_sources.code_of("G1", "NUM", ["Term 1", "Money"], "Recognising coins and notes")
        == f"G1.NUM.{want}"
    )


def test_only_outer_spaces_and_the_bullet_are_removed():
    rows = chain_sources.from_grid(
        [*GRID[:4], ["", "9", "Odd  one", "•  Two  spaces inside, kept. \n• (₹ / £)"]], LAYOUT, "G1"
    )["rows"]
    assert [r["text"] for r in rows if r["kind"] == "learning_objective"] == [
        "Two  spaces inside, kept.",
        "(₹ / £)",
    ]
    assert [r["text"] for r in rows if r["kind"] == "substrand"] == ["Odd  one"]


def test_a_row_no_rule_matches_is_listed_never_dropped():
    skipped = chain_sources.from_grid(GRID, LAYOUT, "G1")["skipped"]
    assert [n for n, _ in skipped] == [0, 3]  # the title row and the header row


def test_reordering_moves_a_line_and_adds_none(conn):
    t = tenant(conn)
    chain_sources.load(conn, t, chain_sources.from_grid(GRID, LAYOUT, "G1"))
    swapped = [*GRID[:4], GRID[5], GRID[4]]
    report = chain_sources.load(conn, t, chain_sources.from_grid(swapped, LAYOUT, "G1"))
    assert report.added == [] and report.vanished == [] and report.changed


def test_a_published_list_keeps_its_printed_codes_and_parents(conn):
    t = tenant(conn)
    source = {
        "framework": {
            "code": "TEST-PUBLISHED",
            "name": "a published list",
            "publisher": "a publisher",
            "kind": "national",
        },
        "level": "G1",
        "rows": [
            {"subject": "NUM", "kind": "competency", "code": "C-1.1", "text": "A competency.", "ord": 1},
            {
                "subject": "NUM",
                "kind": "learning_outcome",
                "code": "LO-1",
                "parent": "C-1.1",
                "text": "An outcome.",
                "ord": 1,
            },
        ],
    }
    chain_sources.load(conn, t, source)
    row = conn.execute(
        "select parent_code, kind from framework_statement where tenant_id = %s and framework_code = 'TEST-PUBLISHED' and code = 'LO-1'",
        (t,),
    ).fetchone()
    assert row == {"parent_code": "C-1.1", "kind": "learning_outcome"}


def test_a_line_already_vanished_is_never_changed(conn):
    t = tenant(conn)
    chain_sources.load(conn, t, chain_sources.from_grid(GRID, LAYOUT, "G1"))
    before = conn.execute(
        "select * from framework_statement where tenant_id = %s and text = 'Understanding tens and ones'",
        (t,),
    ).fetchone()
    chain_sources.load(
        conn,
        t,
        chain_sources.from_grid(
            GRID[:4] + [["", "1", "Numbers & Place Value", "• Counting to 100 (forwards and backwards)"]],
            LAYOUT,
            "G1",
        ),
    )
    after = conn.execute(
        "select * from framework_statement where tenant_id = %s and text = 'Understanding tens and ones'",
        (t,),
    ).fetchone()
    assert after == before
