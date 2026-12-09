"""ADR 0196 item 7, privacy: a parent reads their own child's SIGNED assessment notes and nothing else. No draft, no other
family's child, nothing without the child's consent on record, only the newest signed version of each assessment, and
never the facts behind the words (`pii.parent_assessment_notes`)."""

import hashlib
import json
import os

import pytest

from engine.core import db
from tests.fee_rows import a_child, a_family, a_fee_school
from tests.test_fee_care import a_parent

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "assessment~PN-TEST~2026-12-07~x"


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _note(conn, t, kid, words, key=KEY):
    body = json.dumps(
        {"facts": {"secret": "a fact"}, "draft": {"where_now": [words], "effort_next": [], "at_home": []}}
    )
    return conn.execute(
        "insert into parent_note (tenant_id, child_id, week, body, assessment_key, created_at)"
        " values (%s, %s, '2026-12-07', %s, %s, clock_timestamp()) returning id, body",
        (t, kid, body, key),
    ).fetchone()


def _sign(conn, row):
    with conn.transaction():
        conn.execute(
            "update parent_note set approved_by = 'neha', approved_sha = %s where id = %s",
            (hashlib.sha256(row["body"].encode()).hexdigest(), row["id"]),
        )


def _read(conn, parent, kid):
    return conn.execute("select * from pii.parent_assessment_notes(%s, %s)", (parent, kid)).fetchall()


@pytest.fixture
def home(conn, monkeypatch):
    s = a_fee_school(conn, monkeypatch)
    fam, other = a_family(conn, s), a_family(conn, s)
    kid, theirs = a_child(conn, s, fam, "G2"), a_child(conn, s, other, "G2")
    return s["tenant"], a_parent(conn, s, fam), kid, theirs


def _consent(conn, t, kid):
    if not conn.execute("select 1 from data_register where tenant_id = %s limit 1", (t,)).fetchone():
        conn.execute(
            "insert into data_register (tenant_id, code, ord, what, why, how_long, who_sees, tables)"
            " values (%s, 'pn', 1, 'a note', 'to tell parents', 'a year', 'the parent', %s)",
            (t, ["parent_note"]),
        )
    conn.execute(
        "insert into consent (tenant_id, child_id, decision, given_by, how, recorded_by)"
        " values (%s, %s, 'given', 'mother', 'a signed form', 'a test')",
        (t, kid),
    )


def test_a_signed_note_shows_only_with_consent_and_never_its_facts(conn, home):
    t, parent, kid, _ = home
    n = _note(conn, t, kid, "[child] is comfortable.")
    _sign(conn, n)
    assert _read(conn, parent, kid) == [], "no consent on record: nothing"
    _consent(conn, t, kid)
    got = _read(conn, parent, kid)
    assert [r["words"]["where_now"] for r in got] == [["[child] is comfortable."]]
    assert got[0]["signed_at"] and "secret" not in json.dumps(got, default=str)
    # the school starts keeping something new: consent given before no longer covers it
    conn.execute(
        "insert into data_register (tenant_id, code, ord, what, why, how_long, who_sees, tables)"
        " values (%s, 'pn2', 2, 'more', 'a new reason', 'a year', 'the school', %s)",
        (t, ["parent_note"]),
    )
    assert _read(conn, parent, kid) == []


def test_a_draft_never_shows_and_a_newer_draft_leaves_the_signed_one(conn, home):
    t, parent, kid, _ = home
    _consent(conn, t, kid)
    _note(conn, t, kid, "[child] draft only.", key="assessment~PN-TEST~2026-12-14~x")
    signed = _note(conn, t, kid, "[child] signed words.")
    _sign(conn, signed)
    _note(conn, t, kid, "[child] newer draft.")
    got = _read(conn, parent, kid)
    assert [r["words"]["where_now"] for r in got] == [["[child] signed words."]]


def test_another_familys_child_reads_nothing(conn, home):
    t, parent, _, theirs = home
    _consent(conn, t, theirs)
    _sign(conn, _note(conn, t, theirs, "[child] is theirs."))
    assert _read(conn, parent, theirs) == []


def test_of_two_signed_versions_only_the_newer_shows(conn, home):
    t, parent, kid, _ = home
    _consent(conn, t, kid)
    # two signatures need two transactions; a rolled-back test has one, so the second is stamped as the owner would
    # restore it (triggers off), which is the one way this test may write a signed row by hand
    _sign(conn, _note(conn, t, kid, "[child] first signed version."))
    newer = _note(conn, t, kid, "[child] second signed version.")
    conn.execute("set local session_replication_role = replica")
    conn.execute(
        "update parent_note set approved_by = 'neha', approved_at = clock_timestamp(), approved_sha = 'x' where id = %s",
        (newer["id"],),
    )
    conn.execute("set local session_replication_role = origin")
    got = _read(conn, parent, kid)
    assert [r["words"]["where_now"] for r in got] == [["[child] second signed version."]]
    assert set(got[0]["words"]) == {"where_now", "effort_next", "at_home"}
