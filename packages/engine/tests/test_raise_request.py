"""The office raises a ticket for a parent (ADR 0308, supabase/migrations/20270624090000_office_raises_a_ticket.sql): what a
parent said becomes the same typed ticket their own form makes, marked as written by the office and logged, and nobody but the
office of that parent's own school can do it. Rows are made up and rolled back."""

import os

import psycopg.errors
import pytest

from engine.core import db
from tests import ticket_rows as tr

pytestmark = [
    pytest.mark.core,
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
]

RAISE = "select pii.raise_request(%s, %s, %s, %s, %s, %s, %s) as id"


@pytest.fixture
def school():
    with db.connect() as c:
        yield tr.a_ticket_school(c)
        c.rollback()


def put(s, who, child, type_code, body, dates=(None, None), parent=None, actor="office@example.test"):
    return tr.as_staff(s, who, RAISE, (parent or s["a"]["parent"], child, type_code, body, *dates, actor))[0][
        "id"
    ]


def test_what_a_parent_said_becomes_the_same_ticket_as_their_own_form(school):
    s, c = school, school["c"]
    req = put(s, "office", s["a"]["child"], "injury", "Mother rang: she fell in the play area")
    t = c.execute("select * from ticket where request_id = %s", (req,)).fetchone()
    assert (t["source"], t["type_code"], t["level"]) == ("form", "injury", 4)
    kept = c.execute(
        "select parent_id, body, channel from pii.parent_request where id = %s", (req,)
    ).fetchone()
    assert kept["parent_id"] == s["a"]["parent"]
    assert (kept["body"], kept["channel"]) == ("Mother rang: she fell in the play area", "outside")
    logged = c.execute(
        "select actor, child_id from access_log where action = 'raise_request' and tenant_id = %s",
        (s["tenant"],),
    ).fetchall()
    assert [(r["actor"], r["child_id"]) for r in logged] == [("office@example.test", s["a"]["child"])]


def test_an_absence_keeps_its_days(school):
    s, c = school, school["c"]
    req = put(s, "office", s["a"]["child"], "absence", "Wedding", dates=("2027-03-04", "2027-03-05"))
    a = c.execute(
        "select absent_from::text as a, absent_to::text as b from pii.parent_request where id = %s", (req,)
    ).fetchone()
    assert (a["a"], a["b"]) == ("2027-03-04", "2027-03-05")


def test_only_the_office_raises_one(school):
    s = school
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        put(s, "teacher", s["a"]["child"], "health", "Words")


def test_another_familys_child_no_words_and_no_name_are_refused(school):
    s = school
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        put(s, "office", s["b"]["child"], "health", "Not theirs")
    with pytest.raises(psycopg.errors.CheckViolation):
        put(s, "office", s["a"]["child"], "health", "  ")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        put(s, "office", s["a"]["child"], "health", "Words", actor=" ")


def test_a_parent_of_another_school_is_refused(school):
    s, c = school, school["c"]
    other = c.execute(
        "insert into tenant (name, slug) values ('Other', 'other-raise') returning id"
    ).fetchone()["id"]
    fam = c.execute("insert into family (tenant_id) values (%s) returning id", (other,)).fetchone()["id"]
    stranger = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (other, fam),
    ).fetchone()["id"]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        put(s, "office", None, "health", "Words", parent=stranger)
