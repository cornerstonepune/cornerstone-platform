"""The founders' finance setup in the database (supabase/migrations/20270530090000_finance_setup.sql, ADR 0281): only an owner opens
or changes it, whatever right another role is given; a switch turns on with its registration number, from this month or later; a month
already past reads as it did; nothing written is changed or removed; the website reads the tables only through the doors. Rows are
made up and rolled back."""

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


def as_a(c, role):
    who = rows.a_person(c, f"fin-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", role=role)
    rows.asking_as(c, who)
    return who


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


SWITCH = "select public.finance_switch_set(%s::uuid, %s, %s, %s::date, %s, 'a test')"
ENTITY = "select public.finance_entity_save(%s::uuid, %s, null) as id"
BUSINESS = "select public.finance_business_save(%s, %s::uuid, %s, %s)"


def setup(c):
    return c.execute("select public.finance_setup_get() as g").fetchone()["g"]


def month(c, plus=0):
    y, m = map(int, setup(c)["month"].split("-"))
    n = y * 12 + m - 1 + plus
    return dt.date(n // 12, n % 12 + 1, 1)


def switch(c, entity, item):
    return next(s for s in setup(c)["switches"] if s["entity_id"] == entity and s["item"] == item)


def an_entity(c):
    return str(c.execute(ENTITY, (None, f"Made Up {uuid.uuid4().hex[:6]} Private Limited")).fetchone()["id"])


@pytest.mark.parametrize("role", ["founder", "head", "coordinator", "office", "educator"])
def test_nobody_but_an_owner_reads_or_writes_it_even_with_the_right(c, role):
    as_a(c, "owner")
    entity, when = an_entity(c), month(c)
    c.execute("update role set rights = array_append(rights, 'finance') where code = %s", (role,))
    as_a(c, role)
    assert c.execute("select public.finance_may() as ok").fetchone()["ok"] is False
    no = psycopg.errors.InsufficientPrivilege
    refused(c, "select public.finance_setup_get()", (), "only a founder", no)
    refused(c, ENTITY, (None, "Another Private Limited"), "only a founder", no)
    refused(c, BUSINESS, ("daycare", entity, True, "a contract"), "only a founder", no)
    refused(c, SWITCH, (entity, "pf", True, when, "PUPUN0000001000"), "only a founder", no)


def test_a_person_not_signed_in_is_refused(c):
    c.execute("select set_config('app.staff_id', '', true)")
    refused(
        c, "select public.finance_setup_get()", (), "only a founder", psycopg.errors.InsufficientPrivilege
    )


def test_every_switch_of_a_new_entity_starts_off(c):
    as_a(c, "owner")
    entity = an_entity(c)
    mine = [s for s in setup(c)["switches"] if s["entity_id"] == entity]
    assert [(s["item"], s["on"], s["next_on"]) for s in mine] == [
        (i, False, None) for i in ("pf", "esi", "pt", "lwf", "tds", "gst")
    ]


def test_a_switch_turns_on_from_its_month_with_its_number_and_the_past_stays(c):
    me = as_a(c, "owner")
    entity = an_entity(c)
    refused(c, SWITCH, (entity, "pf", True, month(c), " "), "registration number")
    refused(c, SWITCH, (entity, "pf", True, month(c, -1), "PUPUN1"), "already over")
    refused(c, SWITCH, (entity, "vat", True, month(c), "X1"), "not one of the switches")
    c.execute(SWITCH, (entity, "pf", True, month(c, 2), "PUPUN1"))
    s = switch(c, entity, "pf")
    assert (s["on"], s["next_on"], s["next_from"]) == (False, True, month(c, 2).strftime("%Y-%m"))
    # a nearer change answers the one waiting: off from this month on, so nothing waits
    c.execute(SWITCH, (entity, "pf", False, month(c), None))
    assert (switch(c, entity, "pf")["on"], switch(c, entity, "pf")["next_on"]) == (False, None)
    c.execute(SWITCH, (entity, "pf", True, month(c), "PUPUN2"))
    s = switch(c, entity, "pf")
    assert (s["on"], s["registration_no"], s["next_on"]) == (True, "PUPUN2", None)
    # one entity's switch is its own
    assert switch(c, an_entity(c), "pf")["on"] is False
    log = setup(c)["changes"][:4]
    assert {x["what"] for x in log} == {"finance_switch", "legal_entity"} and me["ask_as"]


def test_since_is_the_start_of_the_run_and_a_dropped_change_leaves_it(c):
    as_a(c, "owner")
    entity = an_entity(c)
    since = month(c, -5)
    c.execute(
        "insert into pii.finance_switch (tenant_id, entity_id, item, is_on, from_month, registration_no, set_by)"
        " select tenant_id, id, 'esi', true, %s, 'ESI1', (select r.staff_id from internal.resolve_staff() r)"
        " from pii.legal_entity where id = %s::uuid",
        (since, entity),
    )
    c.execute(SWITCH, (entity, "esi", False, month(c, 3), None))
    assert switch(c, entity, "esi")["next_on"] is False
    c.execute(SWITCH, (entity, "esi", True, month(c, 3), "ESI1"))  # dropped, as the page does
    c.execute(SWITCH, (entity, "esi", True, month(c), "ESI2"))  # and the number put right
    s = switch(c, entity, "esi")
    assert (s["since"], s["next_on"], s["registration_no"]) == (since.strftime("%Y-%m"), None, "ESI2")


def test_the_log_both_services_read_never_holds_a_registration_number(c):
    as_a(c, "owner")
    c.execute(SWITCH, (an_entity(c), "gst", True, month(c), "27SECRET0000A1Z"))
    held = c.execute(
        "select count(*) as n from change_log l where to_jsonb(l)::text like '%%27SECRET%%'", ()
    ).fetchone()["n"]
    assert held == 0


def test_what_was_switched_is_never_changed_or_removed(c):
    as_a(c, "owner")
    c.execute(SWITCH, (an_entity(c), "gst", True, month(c), "27AAAAA0000A1Z5"))
    for sql in ("update pii.finance_switch set is_on = false", "delete from pii.finance_switch"):
        refused(c, sql, (), "finance_switch", psycopg.errors.Error)


def test_a_business_moves_only_with_its_why_and_a_name_is_used_once(c):
    as_a(c, "owner")
    entity = an_entity(c)
    refused(c, BUSINESS, ("daycare", entity, True, " "), "say why")
    refused(c, BUSINESS, ("canteen", entity, True, "a bill"), "not one of the school's businesses")
    refused(c, BUSINESS, ("daycare", str(uuid.uuid4()), True, "a bill"), "choose the legal entity")
    c.execute(BUSINESS, ("daycare", entity, True, "the parents pay its bank account"))
    row = next(b for b in setup(c)["businesses"] if b["code"] == "daycare")
    assert (row["entity_id"], row["gst_taxable"]) == (entity, True)
    name = next(e["name"] for e in setup(c)["entities"] if e["id"] == entity)
    refused(c, ENTITY, (None, name.upper()), "already on the list")


def test_the_website_reads_the_tables_only_through_the_doors(c):
    for role in ("app_web", "app_engine"):
        for t in ("legal_entity", "finance_business", "finance_switch"):
            assert not c.execute(
                "select has_table_privilege(%s, %s, 'select, insert, update, delete') as ok",
                (role, f"pii.{t}"),
            ).fetchone()["ok"]
