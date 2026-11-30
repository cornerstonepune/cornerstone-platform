"""ADR 0129 decisions 1-3: one loader puts a source into framework_statement exactly as written, with its place; a second
load changes nothing; a line that vanished from the source is reported and never deleted."""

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


def _tables(conn):
    return {
        r["t"]
        for r in conn.execute(
            "select table_name t from information_schema.tables where table_schema = 'public'"
        )
    }


def _lines(conn, t):
    return conn.execute(
        "select l.text, l.ord, u.text unit, u.printed_code unit_no, term.text term, term.note tab, l.level_code, l.area"
        " from framework_statement l join framework_statement u on u.tenant_id = l.tenant_id"
        "  and u.framework_code = l.framework_code and u.code = l.parent_code"
        " join framework_statement term on term.tenant_id = u.tenant_id and term.framework_code = u.framework_code"
        "  and term.code = u.parent_code"
        " where l.tenant_id = %s and l.framework_code = 'CS-SYLLABUS' and l.kind = 'learning_objective'"
        " order by u.ord, l.ord",
        (t,),
    ).fetchall()


def test_the_school_syllabus_goes_into_framework_statement_as_written_with_its_place_and_no_new_table(conn):
    t, before = tenant(conn), _tables(conn)
    chain_sources.load(conn, t, chain_sources.from_grid(GRID, LAYOUT, "G1"))
    rows = _lines(conn, t)
    assert _tables(conn) == before
    assert [(r["text"], r["unit"], r["unit_no"], r["term"], r["tab"], r["ord"]) for r in rows] == [
        (
            "Counting to 100 (forwards and backwards)",
            "Numbers & Place Value",
            "1",
            "Term 1",
            "Curriculum - G1",
            1,
        ),
        ("Reading and writing 2-digit numbers", "Numbers & Place Value", "1", "Term 1", "Curriculum - G1", 2),
        ("Understanding tens and ones", "Numbers & Place Value", "1", "Term 1", "Curriculum - G1", 3),
        ("Recognising coins and notes", "Money", "3", "Term 1", "Curriculum - G1", 1),
        ("Writing amounts in figures (₹ / £ as per usage)", "Money", "3", "Term 1", "Curriculum - G1", 2),
    ]
    assert {(r["level_code"], r["area"]) for r in rows} == {("G1", "NUM")}


def test_a_second_load_changes_nothing(conn):
    t = tenant(conn)
    source = chain_sources.from_grid(GRID, LAYOUT, "G1")
    chain_sources.load(conn, t, source)
    stamp = conn.execute(
        "select max(updated_at) m, count(*) n from framework_statement where framework_code = 'CS-SYLLABUS'"
    ).fetchone()
    again = chain_sources.load(conn, t, source)
    assert (again.added, again.changed, again.vanished) == ([], [], [])
    assert (
        conn.execute(
            "select max(updated_at) m, count(*) n from framework_statement where framework_code = 'CS-SYLLABUS'"
        ).fetchone()
        == stamp
    )


def test_a_line_that_vanished_from_the_source_is_reported_and_kept(conn):
    t = tenant(conn)
    chain_sources.load(conn, t, chain_sources.from_grid(GRID, LAYOUT, "G1"))
    shorter = [*GRID[:5], ["", "3", "Money", "• Recognising coins and notes"]]
    report = chain_sources.load(conn, t, chain_sources.from_grid(shorter, LAYOUT, "G1"))
    gone = chain_sources.code_of(
        "G1", "NUM", ["Term 1", "Money"], "Writing amounts in figures (₹ / £ as per usage)"
    )
    assert report.vanished == [gone]
    assert "Writing amounts in figures (₹ / £ as per usage)" in [r["text"] for r in _lines(conn, t)]
