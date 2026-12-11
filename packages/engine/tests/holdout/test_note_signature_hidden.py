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


def test_one_note_is_signed_per_transaction_so_nothing_signs_a_class_together(conn, two):
    _, n1, n2, _ = two
    _sign(conn, n1)
    with pytest.raises(psycopg.errors.CheckViolation, match="one note is signed at a time"):
        _sign(conn, n2)
    got = conn.execute(
        "select approved_by, approved_at, approved_sha, approved_xact from parent_note where id = %s",
        (n1["id"],),
    ).fetchone()
    assert got["approved_by"] == "neha" and got["approved_at"] and got["approved_sha"] == _sha(n1["body"])
    # nothing a caller can say resets it: the transaction is the database's own
    conn.execute("select set_config('app.note_signed', '', true)")
    with (
        pytest.raises(psycopg.errors.CheckViolation, match="one note is signed at a time"),
        conn.transaction(),
    ):
        conn.execute("update parent_note set approved_xact = null where id = %s", (n2["id"],))
        _sign(conn, n2)


def test_one_statement_over_a_class_is_refused(conn, two):
    t, _, n2, kid = two
    n3 = _note(conn, t, kid, "[child] is growing.")
    with (
        pytest.raises(psycopg.errors.CheckViolation, match="one note is signed at a time"),
        conn.transaction(),
    ):
        conn.execute(
            "update parent_note set approved_by = 'neha', approved_sha = encode(sha256(convert_to(body, 'UTF8')), 'hex')"
            " where id = any(%s)",
            ([n2["id"], n3["id"]],),
        )
    assert (
        conn.execute(
            "select count(*) as n from parent_note where assessment_key = %s and approved_by is not null",
            (KEY,),
        ).fetchone()["n"]
        == 0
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
    with pytest.raises(psycopg.errors.CheckViolation, match="signed after it is written"), conn.transaction():
        conn.execute(
            "insert into parent_note (tenant_id, child_id, week, body, assessment_key, approved_by)"
            " values (%s, %s, '2026-12-07', '{}', %s, 'neha')",
            (t, kid, KEY),
        )
    _sign(conn, n1)
    for change in (
        "body = '{}'",
        """lines = '[{"id": "x", "words": "unsigned words", "evidence": []}]'""",
        "id = gen_random_uuid()",
        "approved_by = 'other'",
        "approved_by = null",
        "approved_sha = null",
        "approved_at = now()",
    ):
        with pytest.raises(psycopg.errors.CheckViolation, match="never changed"), conn.transaction():
            conn.execute(f"update parent_note set {change} where id = %s", (n1["id"],))
    # nor deleted by hand; erasing the child still takes it with them
    with pytest.raises(psycopg.errors.CheckViolation, match="never deleted"), conn.transaction():
        conn.execute("delete from parent_note where id = %s", (n1["id"],))
    conn.execute("delete from enrolment where child_id = %s", (kid,))
    conn.execute("delete from year_programme where child_id = %s", (kid,))
    conn.execute("delete from child where id = %s", (kid,))
    assert conn.execute("select 1 from parent_note where id = %s", (n1["id"],)).fetchone() is None


def test_a_signature_names_someone_and_an_unsigned_note_carries_no_signature(conn, two):
    _, n1, _, _ = two
    with pytest.raises(psycopg.errors.CheckViolation, match="signed with a name"):
        _sign(conn, n1, by=" ")
    with pytest.raises(psycopg.errors.CheckViolation, match="signed with a name"), conn.transaction():
        conn.execute("update parent_note set approved_at = now() where id = %s", (n1["id"],))


def test_of_two_notes_written_at_the_same_moment_only_the_newer_by_id_is_signed(conn, two):
    t, _, _, kid = two
    a, b = (_note(conn, t, kid, w) for w in ("[child] one.", "[child] two."))
    conn.execute("update parent_note set created_at = %s where id = %s", ("2099-01-01 10:00+00", a["id"]))
    conn.execute("update parent_note set created_at = %s where id = %s", ("2099-01-01 10:00+00", b["id"]))
    older, newer = sorted((a, b), key=lambda r: str(r["id"]))
    with pytest.raises(psycopg.errors.CheckViolation, match="newer note"):
        _sign(conn, older)
    _sign(conn, newer)
