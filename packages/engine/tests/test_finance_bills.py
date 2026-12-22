"""Vendor bills and the profit and loss (supabase/migrations/20270607090000_finance_bills.sql, ADR 0285): a bill is never changed, is paid once or
cancelled once, and keeps tax back only while its entity's TDS is on; a year's tuition is earned evenly over the plan's months and adds up to the
charge to the paisa; a reversal undoes its charge; only an owner opens any of it. Rows are made up and rolled back."""

import os
import uuid
from datetime import date
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ADD = "select public.finance_bill_add(%s, %s, %s, '2027-06-03', '2027-06-10', '2027-06-01', %s, %s, %s, null, %s, null) as id"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    """The school the sign-in knows, an owner asking, one new entity that bears everything here, and what the books said before."""
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "finbill-owner@cornerstone.test", role="owner"))
    entity = c.execute(
        "select public.finance_entity_save(null, %s, null) as id", (f"Made Up {uuid.uuid4().hex[:6]} Trust",)
    ).fetchone()["id"]
    return {"tenant": t, "entity": entity}


def add(c, s, vendor="Made-up Landlord", kind="Rent", no=None, amount=100000, gst=0, business="school"):
    return c.execute(ADD, (vendor, kind, no, amount, gst, business, s["entity"])).fetchone()["id"]


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def bill(c, b, month="2027-06-01"):
    got = c.execute("select public.finance_bills_get(%s) as g", (month,)).fetchone()["g"]["bills"]
    return next((x for x in got if x["id"] == str(b)), None)


def pnl(c, a, z, entity):
    got = c.execute("select public.finance_pnl_get(%s, %s, %s) as g", (a, z, entity)).fetchone()["g"]
    return {(x["what"], x["business"]): Decimal(str(x["amount"])) for x in got}


def test_a_bill_is_paid_once_or_cancelled_and_never_changed(c, s):
    b = add(c, s, no="INV-1")
    refused(c, ADD, ("made-up landlord ", "Rent", "inv-1", 5, 0, "school", s["entity"]), "already entered")
    refused(c, ADD, ("X", "Rent", None, 100, 100, "school", s["entity"]), "less than its total")
    refused(c, ADD, ("X", "Bribes", None, 100, 0, "school", s["entity"]), "what the bill is for")
    refused(c, ADD, ("X", "Rent", None, 100, 0, "school", None), "legal entity")
    refused(c, "update pii.finance_bill set amount = 1 where id = %s", (b,), "never changed")
    refused(c, "delete from pii.finance_bill where id = %s", (b,), "never deleted")
    refused(c, "select public.finance_bill_cancel(%s, ' ')", (b,), "say why")
    # an unpaid bill is seen whichever month is open; a paid one only in its own
    assert bill(c, b, "2026-01-01")["state"] in ("unpaid", "late")
    pay = "select public.finance_bill_pay(%s, internal.school_day(%s, now()) + %s, 'UTR 1', %s)"
    refused(c, pay, (b, s["tenant"], 1, 0), "today or before")
    c.execute(pay, (b, s["tenant"], 0, 0))
    assert bill(c, b)["state"] == "paid"
    assert bill(c, b, "2026-01-01") is None
    refused(c, pay, (b, s["tenant"], 0, 5), "TDS is off")
    refused(c, "select public.finance_bill_cancel(%s, 'a slip')", (b,), "already paid")
    # rent has no number: the same one twice for a month is refused, until the first is cancelled
    twice = add(c, s, vendor="Made-up Hall", amount=700)
    refused(
        c,
        ADD,
        ("Made-up Hall", "Rent", None, 700, 0, "school", s["entity"]),
        "already entered for that month",
    )
    c.execute("select public.finance_bill_cancel(%s, 'typed twice')", (twice,))
    add(c, s, vendor="Made-up Hall", amount=700)
    refused(c, "select public.finance_bill_pay(%s, '2026-12-01', 'UTR 2', 0)", (b,), "already paid")


def test_tax_is_kept_back_only_while_the_entitys_switch_is_on(c, s):
    b = add(c, s)
    pay = "select public.finance_bill_pay(%s, internal.school_day(%s, now()), 'UTR 1', 10000)"
    refused(c, pay, (b, s["tenant"]), "TDS is off")
    c.execute(
        "select public.finance_switch_set(%s, 'tds', true, date_trunc('month', internal.school_day(%s, now()))::date, 'PNEX00000X', 'a test')",
        (s["entity"], s["tenant"]),
    )
    c.execute(pay, (b, s["tenant"]))
    assert bill(c, b)["tds_amount"] == 10000


def test_a_bill_is_a_cost_of_its_month_until_it_is_cancelled(c, s):
    b = add(c, s)
    add(c, s, vendor="Made-up Food", kind="Food & catering", amount=2500, business="daycare")
    assert pnl(c, "2027-06-01", "2027-06-01", s["entity"]) == {
        ("Rent", "school"): 100000,
        ("Food & catering", "daycare"): 2500,
    }
    assert pnl(c, "2027-07-01", "2028-03-01", s["entity"]) == {}
    c.execute("select public.finance_bill_cancel(%s, 'typed twice')", (b,))
    assert pnl(c, "2027-04-01", "2028-03-01", s["entity"]) == {("Food & catering", "daycare"): 2500}
    refused(c, "select public.finance_bill_pay(%s, '2026-12-01', 'x', 0)", (b,), "cancelled")


def test_a_years_tuition_is_earned_evenly_and_adds_up_to_the_paisa(c, s):
    plan = c.execute(
        "select id, starts_on from fee_plan where tenant_id = %s and starts_on = '2027-06-01'", (s["tenant"],)
    ).fetchone()["id"]
    child = rows.a_child(c)
    family = c.execute("insert into family (tenant_id) values (%s) returning id", (s["tenant"],)).fetchone()[
        "id"
    ]

    def charge(kind, amount, due, reverses=None):
        got = c.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, one_time_code, label, amount, due_on, reverses, note, recorded_by)"
            " values (%s, %s, %s, %s, %s, %s, %s, 'A made-up line', %s, %s, %s, 'a test', 'a test') returning id",
            (
                s["tenant"],
                plan,
                family,
                child,
                kind,
                1 if kind == "instalment" else None,
                "made_up" if kind == "one_time" else None,
                amount,
                due,
                reverses,
            ),
        ).fetchone()["id"]
        c.execute(
            "insert into pii.finance_tag (tenant_id, charge_id, business, entity_id) values (%s, %s, 'school', %s)",
            (s["tenant"], got, s["entity"]),
        )
        return got

    first = charge("instalment", Decimal("100000.01"), date(2027, 3, 20))
    charge("one_time", 5000, date(2027, 4, 9))
    # due in March, earned from June
    assert pnl(c, "2027-03-01", "2027-03-01", s["entity"]) == {}
    assert pnl(c, "2027-04-01", "2027-05-01", s["entity"]) == {
        ("Admission and one-time fees", "school"): 5000
    }
    months = [
        pnl(c, m, m, s["entity"])[("Tuition", "school")]
        for m in [date(2027 + (n > 12), (n - 1) % 12 + 1, 1) for n in range(6, 18)]
    ]
    assert sum(months) == Decimal("100000.01")
    assert max(months) - min(months) <= Decimal("0.01")
    assert pnl(c, "2028-06-01", "2029-05-01", s["entity"]) == {}
    # the accounting year holds ten of the twelve months
    assert pnl(c, "2027-04-01", "2028-03-01", s["entity"])[("Tuition", "school")] == sum(months[:10])
    charge("reversal", Decimal("-100000.01"), date(2027, 8, 1), first)
    assert pnl(c, "2027-04-01", "2029-05-01", s["entity"]) == {
        ("Admission and one-time fees", "school"): 5000
    }


@pytest.mark.parametrize("role", ["educator", "coordinator", "office"])
def test_nobody_but_an_owner_opens_or_writes_any_of_it(c, s, role):
    b = add(c, s)
    rows.asking_as(c, rows.a_person(c, f"finbill-{role}@cornerstone.test", role=role))
    no = psycopg.errors.InsufficientPrivilege
    refused(c, "select public.finance_bills_get(null)", (), "only a founder", no)
    refused(c, "select public.finance_pnl_get('2027-06-01', '2027-06-01', null)", (), "only a founder", no)
    refused(c, ADD, ("X", "Rent", None, 100, 0, "school", s["entity"]), "only a founder", no)
    refused(c, "select public.finance_bill_pay(%s, '2026-12-01', 'x', 0)", (b,), "only a founder", no)
    refused(c, "select public.finance_bill_cancel(%s, 'x')", (b,), "only a founder", no)
