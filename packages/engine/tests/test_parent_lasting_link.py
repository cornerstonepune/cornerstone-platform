"""A parent's lasting link (ADR 0298) in the database. Rows rolled back; everyone is made up."""

import os

import psycopg
import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = [
    pytest.mark.core,
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
]


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        yield s
        c.rollback()


def made(s, who="a", h="h-a"):
    p = s[who]["parent"]
    s["c"].execute("select pii.office_page_link(%s, %s, %s, 'office@school.test')", (s["tenant"], p, h))
    return h


def opens(s, h):
    return s["c"].execute("select * from pii.open_page_link(%s)", (h,)).fetchone()


def test_every_phone_opens_it_and_it_opens_its_own_parent_only(school):
    h = made(school)
    b = made(school, "b", "h-b")
    first = opens(school, h)
    assert first["parent_id"] == school["a"]["parent"]
    made(school)  # the office takes it again to send: the same row
    assert opens(school, h) == first
    assert opens(school, b)["parent_id"] == school["b"]["parent"]
    assert opens(school, "h-nobody") is None


def test_cancelling_and_a_changed_phone_close_it(school):
    c, a = school["c"], school["a"]
    h = made(school)
    n = c.execute(
        "select pii.close_page_links(%s, %s, 'office@school.test') as n", (school["tenant"], a["parent"])
    )
    assert n.fetchone()["n"] == 1
    assert opens(school, h) is None
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        made(school)  # the same key never comes back
    two = made(school, h="h-two")
    c.execute("update pii.parent set phone = '9000000999' where parent_id = %s", (a["parent"],))
    assert opens(school, two) is None


def test_the_one_time_door_never_opens_a_lasting_link(school):
    h = made(school)
    assert school["c"].execute("select * from pii.open_wa_link(%s)", (h,)).fetchone() is None
