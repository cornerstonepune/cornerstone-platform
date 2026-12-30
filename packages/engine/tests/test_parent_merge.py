"""A parent entered twice becomes one, and two again (supabase/migrations/20270628100000_one_parent_entered_twice.sql, ADR 0331).
A school made for the test, made-up people, rolled back."""

import os

import psycopg
import pytest
from psycopg.types.json import Jsonb

from engine.family import importer
from tests.test_family_tidy import BY, _file, _one, kid, q, school  # noqa: F401  the same made-up school

pytestmark = [
    pytest.mark.core,
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
]
MERGE = "select pii.merge_parent(%s, %s, %s) as id"


def entry(s, last, *, phone=None, email=None, fam=None):  # noqa: F811
    p = _one(
        s["c"],
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Father') returning id",
        s["t"],
        fam or s["fam"],
    )
    s["c"].execute(
        "insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone, email) values (%s, %s, 'Twicefirst', %s, %s, %s)",
        (s["t"], p, last, phone, email),
    )
    return p


def message(s, *to):  # noqa: F811
    staff = _one(
        s["c"],
        "insert into staff (tenant_id, campus_id) values (%s, %s) returning id",
        s["t"],
        s["camp"]["Neev"],
    )
    m = _one(
        s["c"],
        "insert into parent_message (tenant_id, title, body, channels, audience, created_by) values (%s, 'Made up', 'Made up', '{email}', %s, %s) returning id",
        s["t"],
        Jsonb({}),
        staff,
    )
    for p in to:
        s["c"].execute(
            "insert into parent_message_send (tenant_id, message_id, family_id, parent_id, channel) values (%s, %s, %s, %s, 'email')",
            (s["t"], m, s["fam"], p),
        )
    return m


def everything(s):  # noqa: F811
    """Every row a merge may touch, without the time it was last touched."""
    return [
        s["c"]
        .execute(
            f"select to_jsonb(x) - 'updated_at' as j from {t} x where tenant_id = %s order by id", (s["t"],)
        )
        .fetchall()
        for t in ("parent", "pii.parent", "parent_message_send")
    ]


def refused(s, args, why):  # noqa: F811
    before = everything(s)
    with pytest.raises(psycopg.errors.RaiseException, match=why), s["c"].transaction():
        s["c"].execute(MERGE, args)
    assert everything(s) == before


def test_two_entries_become_one_and_can_be_made_two_again(school):  # noqa: F811
    s, c = school, school["c"]
    keep = entry(s, "", phone="9000000021")
    gone = entry(s, "Twicelast", email="twice@example.test")
    both, only = message(s, keep, gone), message(s, gone)
    before = everything(s)

    m = c.execute(MERGE, (keep, gone, BY)).fetchone()["id"]
    now = q(s, "select last_name, email, phone from pii.parent where parent_id = %s", keep)
    assert (now["last_name"], now["email"], now["phone"]) == ("Twicelast", "twice@example.test", "9000000021")
    assert q(s, "select count(*) as n from parent where id = %s", gone)["n"] == 0
    sends = c.execute("select message_id, parent_id from parent_message_send where tenant_id = %s", (s["t"],))
    assert {(r["message_id"], r["parent_id"]) for r in sends} == {(both, keep), (only, keep)}

    c.execute("select pii.unmerge_parent(%s, %s)", (m, BY))
    assert everything(s) == before
    with pytest.raises(psycopg.errors.RaiseException, match="already undone"), c.transaction():
        c.execute("select pii.unmerge_parent(%s, %s)", (m, BY))


def test_the_kept_entry_keeps_its_own_words_and_what_it_was_given_since(school):  # noqa: F811
    s, c = school, school["c"]
    keep = entry(s, "Ownlast", phone="9000000021", email="own@example.test")
    gone = entry(s, "Otherlast", email="other@example.test")
    m = c.execute(MERGE, (keep, gone, BY)).fetchone()["id"]
    names = "select last_name, email from pii.parent where parent_id = %s"
    assert tuple(q(s, names, keep).values()) == ("Ownlast", "own@example.test")
    c.execute("update pii.parent set email = 'new@example.test' where parent_id = %s", (keep,))
    c.execute("select pii.unmerge_parent(%s, %s)", (m, BY))
    assert tuple(q(s, names, keep).values()) == ("Ownlast", "new@example.test")
    assert tuple(q(s, names, gone).values()) == ("Otherlast", "other@example.test")


def test_two_people_or_an_entry_in_use_are_refused_and_nothing_changes(school):  # noqa: F811
    s, c = school, school["c"]
    keep = entry(s, "Twicelast", phone="9000000021")
    other = _one(c, "insert into family (tenant_id) values (%s) returning id", s["t"])
    refused(s, (keep, keep, BY), "the same entry")
    refused(s, (keep, entry(s, "Twicelast", fam=other), BY), "not of one family")
    refused(s, (keep, entry(s, "Hasphone", phone="9000000022"), BY), "phone of its own")
    used = entry(s, "Used")
    c.execute(
        "insert into pii.parent_request (tenant_id, family_id, parent_id, kind, body, channel) values (%s, %s, %s, 'concern', 'Made up', 'page')",
        (s["t"], s["fam"], used),
    )
    refused(s, (keep, used, BY), "is used in pii.parent_request")


def test_the_children_file_does_not_bring_a_merged_entry_back(school, tmp_path):  # noqa: F811
    s, c = school, school["c"]
    kid(s, "K2", "Gurukul")
    keep, gone = entry(s, "Twicelast", phone="9000000021"), entry(s, "Twolast")
    m = c.execute(MERGE, (keep, gone, BY)).fetchone()["id"]
    child = {"Child First Name": "Tidyfirst", "Child Last Name": "Tidylast", "Programs": "K2"}
    dad = {"Parent1 First Name": "Twicefirst", "Parent1 Last Name": "Twolast", "Parent1 Mobile": "9000000021"}
    path = _file(tmp_path, [child | dad])
    assert importer.load(c, path, by=BY)["parents_new"] == 0
    c.execute("select pii.unmerge_parent(%s, %s)", (m, BY))
    assert importer.load(c, path, by=BY)["parents_new"] == 0  # both spellings are there again
    assert (
        q(
            s,
            "select count(*) as n from pii.parent where first_name = 'Twicefirst' and tenant_id = %s",
            s["t"],
        )["n"]
        == 2
    )
