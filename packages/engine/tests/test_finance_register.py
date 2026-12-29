"""The fee register (supabase/migrations/20270620090000_fee_register.sql, ADR 0303): every fee and payment of the months asked for, reversed
ones too; where a family stands, with what it owes and what it paid in advance kept apart; only an owner reads it. Made-up people, rolled back."""

import os
from datetime import date, timedelta
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import fee_rows, rows
from tests.test_finance_tags import charge, reverse_payment

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "finreg-owner@cornerstone.test", role="owner"))
    plan = c.execute(
        "select id, starts_on from fee_plan where tenant_id = %s order by starts_on desc limit 1", (t,)
    ).fetchone()
    campus = {r["name"]: r["id"] for r in c.execute("select id, name from campus where tenant_id = %s", (t,))}
    today = c.execute("select internal.school_day(%s, now()) as d", (t,)).fetchone()["d"]
    return {
        "tenant": t,
        "plan": plan["id"],
        "starts": plan["starts_on"],
        "year": rows.this_year(c, t),
        "gurukul": campus["Gurukul"],
        "neev": campus["Neev"],
        "today": today,
    }


def register(c, first: date, last: date) -> dict:
    return c.execute("select public.finance_register_get(%s, %s, true) as g", (first, last)).fetchone()["g"]


def stand(got: dict, family) -> dict:
    return {
        k: Decimal(str(v))
        for k, v in next(f for f in got["families"] if f["id"] == str(family)).items()
        if k not in ("id", "family", "family_no")
    }


@pytest.mark.core
def test_what_is_owed_and_what_is_paid_in_advance_are_kept_apart_and_add_up(c, s):
    today, later = s["today"], s["today"] + timedelta(days=90)
    owes, early, over = (fee_rows.a_family(c, s) for _ in range(3))
    for family, due, amount, paid in (
        (owes, today, 1000, 400),
        (early, later, 1000, 700),
        (over, today, 1000, 1500),
    ):
        charge(c, s, family, fee_rows.a_child(c, s, family, "G1"), amount, due)
        fee_rows.a_payment(c, s, family, paid, today, ref=f"REG{paid}")
    got = register(c, today, today)
    begun = s["starts"] <= today
    assert stand(got, owes) == {
        "due": 1000,
        "received": 400,
        "unpaid": 600,
        "ahead": 0,
        "next_year": 0 if begun else 400,
        "spare": 0,
    }
    assert stand(got, early) == {
        "due": 0,
        "received": 700,
        "unpaid": 0,
        "ahead": 700,
        "next_year": 0 if begun else 700,
        "spare": 0,
    }
    assert stand(got, over) == {
        "due": 1000,
        "received": 1500,
        "unpaid": 0,
        "ahead": 500,
        "next_year": 0 if begun else 1000,
        "spare": 500,
    }
    for f in got["families"]:
        due, received, unpaid, ahead = (Decimal(str(f[k])) for k in ("due", "received", "unpaid", "ahead"))
        assert due - received == unpaid - ahead


def test_a_payment_says_what_it_was_for_and_a_reversal_stays_in_the_list(c, s):
    today = s["today"]
    family = fee_rows.a_family(c, s)
    line = charge(c, s, family, fee_rows.a_child(c, s, family, "G1"), 1000, today)
    paid = fee_rows.a_payment(c, s, family, 1000, today, ref="REG1000")
    got = register(c, today, today)
    mine = [p for p in got["payments"] if p["family_id"] == str(family)]
    assert [(p["id"], p["for"], p["reference"], p["state"]) for p in mine] == [
        (str(paid), "A made-up line", "REG1000", "stands")
    ]
    fee = next(x for x in got["charges"] if x["id"] == str(line))
    assert (fee["left"], fee["business"], fee["child"], fee["state"]) == (0, "school", "Made", "stands")
    reverse_payment(c, s, paid)
    got = register(c, today, today)
    mine = [p for p in got["payments"] if p["family_id"] == str(family)]
    assert (
        sorted(p["state"] for p in mine) == ["reversal", "reversed"] and sum(p["amount"] for p in mine) == 0
    )
    assert stand(got, family)["unpaid"] == 1000


@pytest.mark.core
def test_a_discount_and_a_correction_count_as_on_the_fees_page(c, s):
    today, later = s["today"], s["today"] + timedelta(days=90)
    before = s["today"].replace(day=1) - timedelta(days=5)
    family = fee_rows.a_family(c, s)
    child = fee_rows.a_child(c, s, family, "G1")
    charge(c, s, family, child, 1000, today)
    charge(c, s, family, child, 1000, later)
    charge(c, s, family, child, -300, later, kind="benefit")
    fee_rows.a_payment(c, s, family, 700, today, ref="REG700")
    got = stand(register(c, today, today), family)
    assert (got["due"], got["unpaid"], got["ahead"]) == (1000, 300, 0)
    # a payment corrected today, whose right entry keeps the old day, is counted once in its own month
    other = fee_rows.a_family(c, s)
    charge(c, s, other, fee_rows.a_child(c, s, other, "G1"), 1000, before)
    wrong = fee_rows.a_payment(c, s, other, 1000, before, ref="REGWRONG")
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " select tenant_id, family_id, -amount, %s, route, reference, id, 'Corrected: a slip', 'a test' from fee_payment where id = %s",
        (today, wrong),
    )
    fee_rows.a_payment(c, s, other, 1000, before, ref="REGRIGHT")
    got = register(c, before, before)
    assert sum(p["amount"] for p in got["payments"] if p["family_id"] == str(other)) == 1000
    assert (stand(got, other)["received"], stand(got, other)["ahead"]) == (1000, 0)


def test_only_the_months_asked_for_are_listed_and_only_to_an_owner(c, s):
    first = date(2027, 6, 1)
    family = fee_rows.a_family(c, s)
    line = charge(c, s, family, fee_rows.a_child(c, s, family, "G1"), 1000, date(2027, 6, 30))
    assert str(line) in {x["id"] for x in register(c, first, first)["charges"]}
    assert str(line) not in {x["id"] for x in register(c, date(2027, 4, 1), date(2027, 5, 1))["charges"]}
    for role in ("founder", "coordinator", "office"):
        rows.asking_as(c, rows.a_person(c, f"finreg-{role}@cornerstone.test", role=role))
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege, match="only a founder"):
            register(c, first, first)
        c.execute("rollback to savepoint s")
