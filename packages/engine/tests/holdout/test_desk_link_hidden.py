"""Hidden (ADR 0164 items 8, 9): `pii.open_wa_link` spends a link once, only while its parent still holds a phone that
gives them back, and returns that phone; a request's chat row cannot name another school's request. Rows rolled back."""

import os

import psycopg
import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        yield s
        c.rollback()


def link(s, parent, h, ends="now() + interval '5 minutes'", used=False):
    s["c"].execute(
        f"insert into parent_wa_link (tenant_id, parent_id, token_hash, expires_at, used_at)"
        f" values (%s, %s, %s, {ends}, {'now()' if used else 'null'})",
        (s["tenant"], parent, h),
    )


def opened(s, h):
    return s["c"].execute("select * from pii.open_wa_link(%s)", (h,)).fetchall()


def test_a_link_opens_once_and_gives_the_parents_phone(school):
    a = school["a"]
    link(school, a["parent"], "h-once")
    assert [(r["parent_id"], r["phone"]) for r in opened(school, "h-once")] == [(a["parent"], "9000000101")]
    assert opened(school, "h-once") == []


def test_a_used_an_expired_or_an_unknown_link_opens_nothing(school):
    a = school["a"]
    link(school, a["parent"], "h-used", used=True)
    link(school, a["parent"], "h-old", ends="now() - interval '1 second'")
    for h in ("h-used", "h-old", "h-nobody", ""):
        assert opened(school, h) == []


def test_a_parent_whose_number_was_taken_away_opens_nothing_and_the_link_stays_unspent(school):
    c, a = school["c"], school["a"]
    link(school, a["parent"], "h-gone")
    c.execute("update pii.parent set phone = null where parent_id = %s", (a["parent"],))
    assert opened(school, "h-gone") == []
    got = c.execute("select used_at from parent_wa_link where token_hash = 'h-gone'").fetchone()
    assert got["used_at"] is None


def test_the_engine_cannot_open_a_link(school):
    c = school["c"]
    got = c.execute("select has_function_privilege('app_engine', 'pii.open_wa_link(text)', 'execute') as yes")
    assert got.fetchone()["yes"] is False


def test_a_chat_row_cannot_name_another_schools_request(school):
    c, b = school["c"], school["b"]
    req = desk.file(school, b["parent"], "concern", body="Ours")
    other = c.execute(
        "insert into tenant (slug, name) values (%s, 'Other') returning id", (school["slug"] + "-x",)
    )
    other = other.fetchone()["id"]
    with pytest.raises(psycopg.errors.ForeignKeyViolation), c.transaction():
        c.execute(
            "insert into parent_request_chat (request_id, tenant_id, conversation) values (%s, %s, 9)",
            (req, other),
        )
    c.execute(
        "insert into parent_request_chat (request_id, tenant_id, conversation) values (%s, %s, 9)",
        (req, school["tenant"]),
    )
