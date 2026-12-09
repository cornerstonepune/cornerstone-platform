"""ADR 0196, the database's own refusals: an assessment note is signed one at a time, on the hash of the exact words
read, only the child's newest note, never inserted signed, and never changed once signed. Whatever code calls it."""

import hashlib
import json
import os

import psycopg
import pytest

from engine.core import db
from tests.rows import a_child_in

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "assessment~SIG-TEST~2026-12-07~x"


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _note(conn, t, kid, words="[child] is comfortable."):
    body = json.dumps({"facts": {}, "draft": {"where_now": [words]}})
    return conn.execute(
        "insert into parent_note (tenant_id, child_id, week, body, assessment_key, created_at)"
        " values (%s, %s, '2026-12-07', %s, %s, clock_timestamp()) returning id, body",
        (t, kid, body, KEY),
    ).fetchone()


def _sha(body):
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def _sign(conn, row, by="neha", sha=None):
    with conn.transaction():
        conn.execute(
            "update parent_note set approved_by = %s, approved_sha = %s where id = %s",
            (by, sha or _sha(row["body"]), row["id"]),
        )


@pytest.fixture
def two(conn):
    t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    a, b = (a_child_in(conn, "SIG-TEST", "G2", str(n), t) for n in (1, 2))
    return t, _note(conn, t, a), _note(conn, t, b), a


def _fresh(conn):
    """A new signature in a new transaction, as each request is: the test's own transaction stands in for one."""
    conn.execute("select set_config('app.note_signed', '', true)")


def test_one_note_is_signed_per_transaction_so_nothing_signs_a_class_together(conn, two):
    t, n1, n2, _ = two
    _sign(conn, n1)
    with pytest.raises(psycopg.errors.CheckViolation, match="one note is signed at a time"):
        _sign(conn, n2)
    row = conn.execute(
        "select approved_by, approved_at, approved_sha from parent_note where id = %s", (n1["id"],)
    )
    got = row.fetchone()
    assert got["approved_by"] == "neha" and got["approved_at"] and got["approved_sha"] == _sha(n1["body"])
    # one statement over several notes is refused the same way
    _fresh(conn)
    with pytest.raises(psycopg.errors.CheckViolation), conn.transaction():
        conn.execute(
            "update parent_note set approved_by = 'neha', approved_sha = encode(sha256(convert_to(body, 'UTF8')), 'hex')"
            " where assessment_key = %s and approved_by is null and id = any(%s)",
            (KEY, [n2["id"], _note(conn, t, two[3], "[child] is growing.")["id"]]),
        )


def test_a_signature_carries_the_hash_of_the_words_and_only_the_newest_note_is_signed(conn, two):
    t, n1, _, kid = two
    with pytest.raises(psycopg.errors.CheckViolation, match="changed since it was read"):
        _sign(conn, n1, sha="0" * 64)
    _note(conn, t, kid, "[child] is comfortable, said again.")
    with pytest.raises(psycopg.errors.CheckViolation, match="newer note"):
        _sign(conn, n1)


def test_a_note_is_never_inserted_signed_and_a_signed_note_never_changes(conn, two):
    t, n1, _, kid = two
    with pytest.raises(psycopg.errors.CheckViolation), conn.transaction():
        conn.execute(
            "insert into parent_note (tenant_id, child_id, week, body, assessment_key, approved_by)"
            " values (%s, %s, '2026-12-07', '{}', %s, 'neha')",
            (t, kid, KEY),
        )
    _sign(conn, n1)
    _fresh(conn)
    for change in ("body = '{}'", "approved_by = 'other'", "approved_by = null", "approved_sha = null"):
        with pytest.raises(psycopg.errors.CheckViolation, match="never changed"), conn.transaction():
            conn.execute(f"update parent_note set {change} where id = %s", (n1["id"],))
