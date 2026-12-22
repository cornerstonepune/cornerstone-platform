"""Salaries and the monthly pay run (supabase/migrations/20270608090000_finance_pay.sql, ADR 0286): a raise is a new row and moves only open payslips;
closing pays each person's approved claims once and freezes the payslip; what the law keeps back is accepted only while its switch is on; a closed
month is a cost once; only an owner opens any of it, and no pay reaches change_log. Rows are made up and rolled back."""

import os
import uuid
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

SALARY = "select public.finance_salary_set(%s, %s, %s, %s, null, %s, 'a test letter')"
SLIP = "select public.finance_slip_set(%s, %s::numeric, %s::numeric, %s, %s::jsonb)"
CLOSE = "select public.finance_pay_close(%s, %s, internal.school_day(%s, now()), 'NEFT 1', %s)"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    """An owner asking, a new entity, two members of staff, and the month being paid (this one, so a switch may turn on in it)."""
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "finpay-owner@cornerstone.test", role="owner"))
    entity = c.execute(
        "select public.finance_entity_save(null, %s, null) as id", (f"Made Up {uuid.uuid4().hex[:6]} Trust",)
    ).fetchone()["id"]
    who = []
    for n in ("one", "two"):
        rows.a_person(c, f"finpay-{n}@cornerstone.test", role="educator")
        who.append(
            c.execute(
                "select staff_id from pii.staff where email = %s", (f"finpay-{n}@cornerstone.test",)
            ).fetchone()["staff_id"]
        )
    m = c.execute("select date_trunc('month', internal.school_day(%s, now()))::date as m", (t,)).fetchone()[
        "m"
    ]
    prev = c.execute("select (%s::date - interval '1 month')::date as m", (m,)).fetchone()["m"]
    campus = c.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    return {
        "tenant": t,
        "entity": entity,
        "one": who[0],
        "two": who[1],
        "month": m,
        "prev": prev,
        "campus": campus,
    }


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def slip(c, s, who="one", month=None):
    got = c.execute("select public.finance_pay_get(%s) as g", (month or s["month"],)).fetchone()["g"]["slips"]
    return next((x for x in got if x["staff_id"] == str(s[who])), None)


def opened(c, s, one=31000, two=20000):
    c.execute(SALARY, (s["one"], s["month"], one, "school", s["entity"]))
    if two:
        c.execute(SALARY, (s["two"], s["month"], two, "daycare", s["entity"]))
    c.execute("select public.finance_pay_start(%s)", (s["month"],))


def a_claim(c, s, amount, decision="approved", who="one"):
    e = c.execute(
        "insert into expense (tenant_id, campus_id, claimant_id, spent_on, amount, vendor, category, rule_version)"
        " values (%s, %s, %s, %s, %s, 'Made-up shop', 'Stationery & art supplies', 1) returning id",
        (s["tenant"], s["campus"], s[who], s["month"], amount),
    ).fetchone()["id"]
    if decision:
        c.execute(
            "insert into approval (tenant_id, kind, target, decision, reason, by) values (%s, 'expense', %s, %s, 'a test', 'a test')",
            (s["tenant"], str(e), decision),
        )
    return e


def test_a_months_pay_is_the_salary_and_the_approved_claims_paid_once(c, s):
    opened(c, s)
    good = a_claim(c, s, 500)
    waiting, back = a_claim(c, s, 70, None), a_claim(c, s, 80, "sent_back")
    got = slip(c, s)
    assert (got["pay"], got["claims"], got["net"]) == (31000, 500, 31500)
    refused(c, CLOSE, (s["month"], s["entity"], s["tenant"], 51000), "total has changed")
    refused(
        c,
        "select public.finance_pay_close(%s, %s, '2099-01-01', 'x', 51500)",
        (s["month"], s["entity"]),
        "today or before",
    )
    c.execute(CLOSE, (s["month"], s["entity"], s["tenant"], 51500))
    paid = {
        r["id"]: r["payment_ref"]
        for r in c.execute(
            "select id, payment_ref from expense where id = any(%s)", ([good, waiting, back],)
        ).fetchall()
    }
    assert paid == {good: "NEFT 1", waiting: None, back: None}
    # a paid claim stays paid, whichever page asks
    refused(c, "update expense set status = 'withdrawn' where id = %s", (good,), "already paid")
    refused(c, "update expense set payment_ref = 'again' where id = %s", (good,), "already paid")
    # a claim approved later waits for the next month, and the closed slip keeps what it paid
    a_claim(c, s, 900)
    assert slip(c, s)["net"] == 31500
    refused(c, CLOSE, (s["month"], s["entity"], s["tenant"], 0), "no open pay")
    refused(c, "update pii.payslip set extra = 1, extra_why = 'x' where id = %s", (got["id"],), "closed")
    refused(c, "delete from pii.payslip where id = %s", (got["id"],), "closed")
    refused(c, SLIP, (got["id"], 1, 0, None, "{}"), "closed")
    refused(c, SALARY, (s["one"], s["month"], 5, "school", s["entity"]), "already closed")


def test_a_raise_moves_open_payslips_only_and_a_leaver_has_none(c, s):
    c.execute(SALARY, (s["one"], s["prev"], 10000, "school", s["entity"]))
    c.execute("select public.finance_pay_start(%s)", (s["prev"],))
    opened(c, s, one=12000)
    refused(c, CLOSE, (s["month"], s["entity"], s["tenant"], 32000), "earlier month is still open")
    c.execute(CLOSE, (s["prev"], s["entity"], s["tenant"], 10000))
    c.execute(SALARY, (s["one"], s["month"], 15000, "clubs", s["entity"]))
    assert (slip(c, s)["monthly"], slip(c, s)["business"]) == (15000, "clubs")
    assert slip(c, s, month=s["prev"])["monthly"] == 10000
    c.execute(SALARY, (s["two"], s["month"], 0, "daycare", s["entity"]))
    assert slip(c, s, "two") is None
    refused(c, "update pii.salary set monthly = 1", (), "never changed|append-only|not allowed|cannot")


def test_days_not_paid_and_an_extra(c, s):
    opened(c, s, one=30000)
    i, days = slip(c, s)["id"], slip(c, s)["days"]
    refused(c, SLIP, (i, 0, 500, " ", "{}"), "what the extra is for")
    refused(c, SLIP, (i, days + 1, 0, None, "{}"), "days not paid")
    refused(c, SLIP, (i, days, -1, "a slip", "{}"), "less than nothing")
    c.execute(SLIP, (i, 2.5, -100, "paid too much last month", "{}"))
    want = (Decimal(30000) * (Decimal(days) - Decimal("2.5")) / days).quantize(Decimal("0.01")) - 100
    assert Decimal(str(slip(c, s)["pay"])) == want


def test_what_the_law_keeps_back_needs_its_switch(c, s):
    opened(c, s)
    i = slip(c, s)["id"]
    refused(c, SLIP, (i, 0, 0, None, '{"pt": 200}'), "PT is off")
    refused(c, SLIP, (i, 0, 0, None, '{"employer_pf": 200}'), "PF is off")
    refused(c, SLIP, (i, 0, 0, None, '{"net": 5}'), "not something kept back")
    for item in ("pt", "pf"):
        c.execute(
            "select public.finance_switch_set(%s, %s, true, %s, 'MADEUP00001', 'a test')",
            (s["entity"], item, s["month"]),
        )
    c.execute(SLIP, (i, 0, 0, None, '{"pt": 200, "pf": 1800, "employer_pf": 1800}'))
    got = slip(c, s)
    assert (got["pay"], got["kept"], got["employer"], got["net"]) == (31000, 2000, 1800, 29000)
    # turned off again before the close: the amount typed under it does not go through
    c.execute(
        "select public.finance_switch_set(%s, 'pt', false, %s, null, 'a test')", (s["entity"], s["month"])
    )
    refused(c, CLOSE, (s["month"], s["entity"], s["tenant"], 49000), "switch that is off")
    refused(c, SALARY, (s["one"], s["month"], 1500, "school", s["entity"]), "fall below zero")


def test_a_month_opened_by_mistake_is_dropped_and_a_late_joiner_is_added(c, s):
    opened(c, s, two=None)
    drop = "select public.finance_pay_drop(%s)"
    c.execute(CLOSE, (s["month"], s["entity"], s["tenant"], 31000))
    refused(c, drop, (s["month"],), "no open payslip")
    c.execute(SALARY, (s["two"], s["month"], 20000, "daycare", s["entity"]))
    c.execute("select public.finance_pay_start(%s)", (s["month"],))
    assert (slip(c, s)["closed"], slip(c, s, "two")["closed"]) == (True, False)
    c.execute(drop, (s["month"],))
    assert (slip(c, s)["closed"], slip(c, s, "two")) == (True, None)


def test_a_closed_months_pay_is_a_cost_once_and_no_pay_is_logged(c, s):
    a_claim(c, s, 500)
    opened(c, s)

    def costs():
        got = c.execute(
            "select public.finance_pnl_get(%s, %s, %s) as g", (s["month"], s["month"], s["entity"])
        ).fetchone()["g"]
        return {(x["what"], x["business"]): x["amount"] for x in got}

    assert costs() == {}
    c.execute(CLOSE, (s["month"], s["entity"], s["tenant"], 51500))
    assert costs() == {("Salaries", "school"): 31000, ("Salaries", "daycare"): 20000}
    n = c.execute(
        "select count(*) as n from change_log where table_name in ('salary', 'payslip')"
    ).fetchone()["n"]
    assert n == 0


@pytest.mark.parametrize("role", ["educator", "coordinator", "office", "founder"])
def test_nobody_but_an_owner_opens_or_writes_pay(c, s, role):
    opened(c, s)
    i = slip(c, s)["id"]
    rows.asking_as(c, rows.a_person(c, f"finpay-{role}@cornerstone.test", role=role))
    no = psycopg.errors.InsufficientPrivilege
    refused(c, "select public.finance_pay_get(null)", (), "only a founder", no)
    refused(c, SALARY, (s["one"], s["month"], 1, "school", s["entity"]), "only a founder", no)
    refused(c, "select public.finance_pay_start(%s)", (s["month"],), "only a founder", no)
    refused(c, SLIP, (i, 0, 0, None, "{}"), "only a founder", no)
    refused(c, CLOSE, (s["month"], s["entity"], s["tenant"], 1), "only a founder", no)
