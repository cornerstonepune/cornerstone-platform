"""The 1:1 log in the database (supabase/migrations/20270528090000_one_to_one.sql, ADR 0277): a coordinator signs a 1:1 and each
action becomes a task on its owner; the next 1:1 opens with what is still open; only the person, who held it and the school's leaders
see it; an educator cannot hold one; a signed 1:1 is never changed; the website reads the table only through the doors. Rows are made
up and rolled back."""

import datetime as dt
import os
import uuid

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


class Person(str):
    """A member of staff's id (what the doors take), keeping who they are for asking as them."""

    signed: dict


def person(c, role):
    got = rows.a_person(c, f"oto-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", role=role)
    p = Person(got["ask_as"])
    p.signed = got
    return p


def as_(c, who):
    rows.asking_as(c, who.signed)


def refused(c, sql, args, words):
    c.execute("savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def later(days=3):
    return (dt.date.today() + dt.timedelta(days=days)).isoformat()


def sign(c, with_, actions, summary="Papers are late; the games worked."):
    import json

    return c.execute(
        "select public.one_to_one_sign(%s, 'the words of the talk', %s, %s::jsonb) as id",
        (with_, summary, json.dumps(actions)),
    ).fetchone()["id"]


def test_signing_keeps_the_talk_and_puts_each_action_on_its_owner(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, coordinator)
    oto = sign(
        c,
        educator,
        [
            {"title": "Upload the November papers", "who": "them", "due_on": later()},
            {"title": "Ask ops to fix the scanner", "who": "me", "due_on": None},
        ],
    )
    tasks = c.execute(
        "select title, owner_id, asked_by, source from task where one_to_one_id = %s order by title", (oto,)
    ).fetchall()
    assert [(t["title"], str(t["owner_id"]), str(t["asked_by"]), t["source"]) for t in tasks] == [
        ("Ask ops to fix the scanner", coordinator, coordinator, "1:1"),
        ("Upload the November papers", educator, coordinator, "1:1"),
    ]
    got = c.execute("select public.one_to_one_get(%s) as g", (oto,)).fetchone()["g"]
    assert got["words"] == "the words of the talk" and len(got["actions"]) == 2


def test_the_next_one_opens_with_what_is_still_open(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, coordinator)
    oto = sign(
        c,
        educator,
        [{"title": "A", "who": "them", "due_on": later()}, {"title": "B", "who": "me", "due_on": later()}],
    )
    a = c.execute("select id from task where one_to_one_id = %s and title = 'A'", (oto,)).fetchone()["id"]
    as_(c, educator)
    c.execute(
        "select public.one_to_one_action_done(%s, true)", (a,)
    )  # the educator ticks their own, Work's pilot aside
    as_(c, coordinator)
    left = c.execute("select title from public.one_to_one_open_actions(%s)", (educator,)).fetchall()
    assert [r["title"] for r in left] == ["B"]
    line = [
        p
        for p in c.execute("select * from public.one_to_one_people()").fetchall()
        if str(p["staff_id"]) == educator
    ][0]
    assert (line["talks"], line["open"]) == (1, 1)


def test_only_the_person_who_held_it_and_leaders_see_it(c):
    coordinator, educator, other, office = (
        person(c, "coordinator"),
        person(c, "educator"),
        person(c, "educator"),
        person(c, "office"),
    )
    as_(c, coordinator)
    oto = sign(c, educator, [{"title": "A", "who": "them", "due_on": None}])
    for who, sees in (
        (educator, True),
        (other, False),
        (office, False),
        (person(c, "head"), True),
        (person(c, "founder"), True),
    ):
        as_(c, who)
        assert (
            c.execute("select public.one_to_one_get(%s) as g", (oto,)).fetchone()["g"] is not None
        ) is sees
        assert (
            bool(c.execute("select 1 from public.one_to_one_list(null) where id = %s", (oto,)).fetchall())
            is sees
        )
    as_(c, other)
    assert [p["staff_id"] for p in c.execute("select * from public.one_to_one_people()").fetchall()] == []
    t = c.execute("select id from task where one_to_one_id = %s", (oto,)).fetchone()["id"]
    refused(c, "select public.one_to_one_action_done(%s, true)", (t,), "not found")


def test_an_educator_cannot_hold_one_and_a_bad_action_is_refused(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, educator)
    refused(c, "select public.one_to_one_sign(%s, null, 'x', '[]')", (coordinator,), "holds a 1:1")
    as_(c, coordinator)
    refused(c, "select public.one_to_one_sign(%s, null, ' ', '[]')", (educator,), "summary")
    refused(
        c,
        "select public.one_to_one_sign(%s, null, 'x', %s::jsonb)",
        (educator, '[{"title": "A", "who": "them", "due_on": "2001-01-01"}]'),
        "today or later",
    )
    refused(
        c,
        "select public.one_to_one_sign(%s, null, 'x', %s::jsonb)",
        (educator, '[{"title": "A", "who": "him"}]'),
        "who does",
    )
    refused(c, "select public.one_to_one_sign(%s, null, 'x', '[]')", (coordinator,), "who the 1:1 was with")


def test_a_signed_one_is_never_changed(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, coordinator)
    oto = sign(c, educator, [])
    refused(c, "update pii.one_to_one set summary = 'other' where id = %s", (oto,), "kept as it was signed")
    refused(c, "delete from pii.one_to_one where id = %s", (oto,), "kept as it was signed")


def test_the_website_reads_the_table_only_through_the_doors(c):
    got = c.execute(
        "select has_table_privilege('app_web', 'pii.one_to_one', 'select') as s, has_table_privilege('app_web', 'pii.one_to_one', 'insert') as i"
    ).fetchone()
    assert (got["s"], got["i"]) == (False, False)
