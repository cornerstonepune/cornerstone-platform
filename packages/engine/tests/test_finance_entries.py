"""What is behind each figure of the profit and loss, and shared costs split (supabase/migrations/20270623090000_finance_entries.sql, ADR 0307): the entries
under a head add up to its figure to the paisa, a shared cost is split only as a founder said and only from that month, its parts add up to the cost, and only
an owner opens or writes any of it. Rows are made up and rolled back."""

import json
import os
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ADD = "select public.finance_bill_add(%s, %s, %s, %s, %s, %s, %s, 0, %s, null, %s, null)"
SPLIT = "select public.finance_split_set(%s, %s, %s, 'a test')"
PNL = "select public.finance_pnl_get(%s, %s, %s) as g"
ENTRIES = "select public.finance_entries_get(%s, %s, %s, %s) as g"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    """An owner asking, one new entity, and the first two months of this accounting year."""
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "entries-owner@cornerstone.test", role="owner"))
    c.execute("delete from config where key = 'finance.split'")
    entity = c.execute(
        "select public.finance_entity_save(null, 'Made Up Entries Trust', null) as id"
    ).fetchone()["id"]
    m = c.execute(
        "select a::date as a, (a + interval '1 month')::date as b from (select date_trunc('year', internal.school_day(%s, now()) - interval '3 months')"
        " + interval '3 months' as a) x",
        (t,),
    ).fetchone()
    return {"tenant": t, "entity": entity, "first": m["a"], "second": m["b"]}


def add(c, s, kind, amount, month, business="shared", no="1"):
    c.execute(
        ADD, (f"Made-up {kind}", kind, f"{no}/{month}", month, month, month, amount, business, s["entity"])
    )


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def by(c, s, a, z):
    got = c.execute(PNL, (a, z, s["entity"])).fetchone()["g"]
    return {(x["head"], x["business"]): Decimal(str(x["amount"])) for x in got}


def test_a_shared_cost_is_split_as_said_from_the_month_said_and_adds_up(c, s):
    for month in (s["first"], s["second"]):
        add(c, s, "Rent", Decimal("100000.01"), month)
        add(c, s, "Software", 900, month)
        add(c, s, "Repairs & maintenance", 50, month, business="daycare")
    assert by(c, s, s["first"], s["first"])[("Rent", "shared")] == Decimal("100000.01")
    third = {"school": 33.33, "daycare": 33.33, "clubs": 33.34}
    c.execute(SPLIT, ("space", s["second"], json.dumps(third)))
    # the month before it was said stays as it was
    assert by(c, s, s["first"], s["first"])[("Rent", "shared")] == Decimal("100000.01")
    got = by(c, s, s["second"], s["second"])
    parts = {b: got.get(("Rent", b)) for b in ("school", "daycare", "clubs", "transport", "shared")}
    assert parts["transport"] is None and parts["shared"] is None
    assert parts["school"] + parts["daycare"] + parts["clubs"] == Decimal("100000.01")
    assert abs(parts["school"] - Decimal("33330")) <= Decimal("0.01")
    # the office's costs are never split, and a cost that already has its business is left where it is
    assert got[("Software", "shared")] == 900
    assert got[("Repairs", "daycare")] == 50
    # said again for the same month: the newer answer, and one row a month
    c.execute(SPLIT, ("space", s["second"], json.dumps({"school": 100})))
    assert by(c, s, s["second"], s["second"])[("Rent", "school")] == Decimal("100000.01")
    kept = c.execute("select value as v from config where key = 'finance.split'").fetchone()["v"]
    assert len(kept) == 1


def test_a_shared_persons_pay_is_split_by_hours_not_by_space(c, s):
    rows.a_person(c, "entries-one@cornerstone.test", role="educator")
    staff = c.execute(
        "select staff_id as id from pii.staff where email = 'entries-one@cornerstone.test'"
    ).fetchone()["id"]
    month = c.execute(
        "select date_trunc('month', internal.school_day(%s, now()))::date as m", (s["tenant"],)
    ).fetchone()["m"]
    c.execute(SPLIT, ("space", s["first"], json.dumps({"school": 100})))
    c.execute(SPLIT, ("hours", s["first"], json.dumps({"school": 75, "daycare": 25})))
    c.execute(
        "select public.finance_salary_set(%s, %s, 20000, 'shared', null, %s, 'a test letter', 'campus')",
        (staff, month, s["entity"]),
    )
    c.execute("select public.finance_pay_start(%s)", (month,))
    c.execute(
        "select public.finance_pay_close(%s, %s, internal.school_day(%s, now()), 'NEFT 1', 20000)",
        (month, s["entity"], s["tenant"]),
    )
    assert by(c, s, month, month) == {("Campus staff", "school"): 15000, ("Campus staff", "daycare"): 5000}
    (a, b) = c.execute(ENTRIES, (month, month, s["entity"], "Campus staff")).fetchone()["g"]
    assert {a["amount"], b["amount"]} == {15000, 5000} and a["shared"] and a["paid_ref"] == "NEFT 1"


def test_the_entries_under_every_head_add_up_to_its_figure(c, s):
    c.execute(SPLIT, ("space", s["first"], json.dumps({"school": 70, "daycare": 30})))
    add(c, s, "Rent", Decimal("333.33"), s["first"])
    add(c, s, "Electricity & water", 41, s["first"], business="school")
    add(c, s, "Internet & phone", 59, s["second"], business="school")
    a, z = s["first"], (s["first"].replace(year=s["first"].year + 1))
    for entity in (s["entity"], None):  # the made-up entity, then every fee and cost the database holds
        figures = c.execute(PNL, (a, z, entity)).fetchone()["g"]
        for head in {x["head"] for x in figures}:
            behind = c.execute(ENTRIES, (a, z, entity, head)).fetchone()["g"]
            assert len({e["id"] for e in behind}) == len(behind), f"an entry of {head} is listed twice"
            for b in {x["business"] for x in figures if x["head"] == head}:
                figure = sum(
                    Decimal(str(x["amount"])) for x in figures if (x["head"], x["business"]) == (head, b)
                )
                assert sum(Decimal(str(e["amount"])) for e in behind if e["business"] == b) == figure, (
                    head,
                    b,
                )
    light = c.execute(ENTRIES, (a, z, s["entity"], "Utilities")).fetchone()["g"]
    assert [(e["what"], e["who"], e["amount"], e["paid_on"]) for e in light] == [
        ("Electricity & water", "Made-up Electricity & water", 41, None),
        ("Internet & phone", "Made-up Internet & phone", 59, None),
    ]


def test_a_split_that_does_not_make_a_hundred_is_refused(c, s):
    refused(c, SPLIT, ("space", s["first"], json.dumps({"school": 70, "daycare": 20})), "add up to 100")
    refused(c, SPLIT, ("space", s["first"], json.dumps({"school": 120, "daycare": -20})), "add up to 100")
    refused(c, SPLIT, ("space", s["first"], json.dumps({"shared": 100})), "as a number")
    refused(c, SPLIT, ("space", s["first"], json.dumps({"school": "100"})), "as a number")
    refused(c, SPLIT, ("space", "2020-01-01", json.dumps({"school": 100})), "this accounting year")
    refused(c, SPLIT, ("heads", s["first"], json.dumps({"school": 100})), "being split")


@pytest.mark.parametrize("role", ["educator", "coordinator", "office", "founder"])
def test_nobody_but_an_owner_opens_or_writes_it(c, s, role):
    rows.asking_as(c, rows.a_person(c, f"entries-{role}@cornerstone.test", role=role))
    no = psycopg.errors.InsufficientPrivilege
    refused(c, ENTRIES, (s["first"], s["first"], None, "Rent"), "only a founder", no)
    refused(c, SPLIT, ("space", s["first"], json.dumps({"school": 100})), "only a founder", no)
