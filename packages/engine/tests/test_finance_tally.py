"""One Tally file per legal entity (supabase/migrations/20270610090000_finance_tally.sql, ADR 0288): every entry adds to zero and an entity's file says
what its profit and loss says; money in one entity's bank for another's fee is a current account between the two; a closed month is never changed and
what moves later comes once, in the next file; nobody is named; only an owner opens any of it. Rows are made up and rolled back."""

import os
import uuid
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

CLOSE = "select public.finance_file_close(%s, %s, %s, %s)"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    """An owner asking; two new entities, `bank` whose account the fees land in and `buses` that runs transport, books from three months back."""
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "fintally-owner@cornerstone.test", role="owner"))
    made = {
        k: c.execute(
            "select public.finance_entity_save(null, %s, null) as id",
            (f"Made Up {k} {uuid.uuid4().hex[:6]}",),
        ).fetchone()["id"]
        for k in ("bank", "buses")
    }
    m = c.execute("select date_trunc('month', internal.school_day(%s, now()))::date as m", (t,)).fetchone()[
        "m"
    ]
    month = {
        n: c.execute("select (%s::date - make_interval(months => %s))::date as m", (m, n)).fetchone()["m"]
        for n in range(5)
    }
    c.execute("update pii.legal_entity set books_from = %s where tenant_id = %s", (month[3], t))
    # the lines already in the test database belong to no entity until each business has one
    for b in ("school", "daycare", "clubs", "shared"):
        c.execute(
            "insert into pii.finance_business (tenant_id, code, entity_id) values (%s, %s, %s) on conflict (tenant_id, code) do nothing",
            (t, b, made["bank"]),
        )
    c.execute("select public.finance_business_save('transport', %s, false, 'a test')", (made["buses"],))
    c.execute(
        "insert into pii.finance_tag (tenant_id, charge_id, expense_id, business, campus_id, entity_id, why)"
        " select g.tenant_id, g.charge_id, g.expense_id, g.business, g.campus_id, %s, 'a test' from (select distinct on (charge_id, expense_id) * from pii.finance_tag"
        " where tenant_id = %s order by charge_id, expense_id, seq desc) g where g.entity_id is null",
        (made["bank"], t),
    )
    c.execute("select public.finance_file_bank_set(%s)", (made["bank"],))
    plan = c.execute(
        "select id from fee_plan where tenant_id = %s order by starts_on limit 1", (t,)
    ).fetchone()["id"]
    return {
        "tenant": t, **made, "month": month, "plan": plan, "child": rows.a_child(c),
        "family": c.execute("insert into family (tenant_id) values (%s) returning id", (t,)).fetchone()["id"],
        "campus": c.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"],
    }  # fmt: skip


def bus(c, s, amount, month, reverses=None):
    """A bus fee of one month (a reversal when `reverses`), which belongs to `buses`."""
    made = c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, service_month, reverses, note, recorded_by)"
        " values (%s, %s, %s, %s, %s, %s, 'Made-up bus', %s, %s, %s, %s, 'a test', 'a test') returning id",
        (s["tenant"], s["plan"], s["family"], s["child"], "reversal" if reverses else "service", None if reverses else "transport",
         amount, month, None if reverses else month, reverses),
    ).fetchone()["id"]  # fmt: skip
    return made


def paid(c, s, amount, day, reverses=None):
    return c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, %s, %s, 'transfer', 'made-up', %s, 'a test', 'a test') returning id",
        (s["tenant"], s["family"], amount, day, reverses),
    ).fetchone()["id"]


def file(c, s, who, month):
    got = c.execute("select public.finance_file_get(%s) as g", (month,)).fetchone()["g"]
    e = next(x for x in got["entities"] if x["id"] == str(s[who]))
    by = {}
    for x in e["lines"]:
        by.setdefault(x["key"], {})[x["ledger"]] = Decimal(str(x["amount"]))
    assert all(sum(v.values()) == 0 for v in by.values()), "every entry adds to zero"
    return e | {"by": by}


def close(c, s, who, month):
    e = file(c, s, who, month)
    debit = sum((Decimal(str(x["amount"])) for x in e["lines"] if x["amount"] > 0), Decimal(0))
    c.execute(CLOSE, (s[who], month, len(e["lines"]), debit))
    return e


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def name(c, s, who):
    return c.execute("select name from pii.legal_entity where id = %s", (s[who],)).fetchone()["name"]


@pytest.mark.core
def test_a_fee_of_one_entity_in_the_other_ones_bank(c, s):
    m = s["month"][2]
    bus(c, s, 1200, m)
    pay = paid(c, s, 1500, m.replace(day=9))
    buses, bank = file(c, s, "buses", m), file(c, s, "bank", m)
    key = f"receipt:{pay}:{m.replace(day=9)}"
    # the whole payment is in the bank; what was for the bus is owed on, what was for nothing yet stays with the entity it was paid to
    assert bank["by"][key] == {
        "School bank account": 1500,
        "Fees from parents": -300,
        f"Current account: {name(c, s, 'buses')}": -1200,
    }
    assert buses["by"][key] == {f"Current account: {name(c, s, 'bank')}": 1200, "Fees from parents": -1200}
    assert buses["by"][f"fees:{m:%Y-%m}"]["Monthly services"] <= -1200
    # money given back leaves the bank and both accounts
    back = paid(c, s, -1500, m.replace(day=20), reverses=pay)
    assert file(c, s, "bank", m)["by"][f"receipt:{back}:{m.replace(day=20)}"]["School bank account"] == -1500


def test_a_file_says_what_the_profit_and_loss_says(c, s):
    m = s["month"][1]
    bus(c, s, 900, m)
    c.execute(
        "insert into pii.finance_bill (tenant_id, vendor, kind, billed_on, due_on, for_month, amount, business, entity_id, entered_by, paid_on, paid_ref, tds_amount, paid_by)"
        " select %s, 'Made-up Motors', 'Bus hire', %s, %s, %s, 700, 'transport', %s, x.id, %s, 'N1', 14, x.id from staff x where x.tenant_id = %s limit 1",
        (s["tenant"], m, m, m, s["buses"], m.replace(day=5), s["tenant"]),
    )
    e = file(c, s, "buses", m)
    bill = next(k for k in e["by"] if k.startswith("bill:"))
    assert e["by"][bill] == {"Bus hire": 700, "Made-up Motors": -700}
    assert e["by"][bill.replace("bill:", "bill-paid:")] == {
        "Made-up Motors": 700,
        "School bank account": -686,
        "TDS to pay": -14,
    }
    # paid in cash, it leaves the cash box
    cash = c.execute(
        "insert into pii.finance_bill (tenant_id, vendor, kind, billed_on, due_on, for_month, amount, business, entity_id, entered_by, paid_on, paid_ref, paid_by)"
        " select %s, 'Made-up Taxis', 'Bus hire', %s, %s, %s, 60, 'transport', %s, x.id, %s, 'Cash', x.id from staff x where x.tenant_id = %s limit 1 returning id",
        (s["tenant"], m, m, m, s["buses"], m, s["tenant"]),
    ).fetchone()["id"]
    assert file(c, s, "buses", m)["by"][f"bill-paid:{cash}"] == {"Made-up Taxis": 60, "Cash": -60}
    for who in ("buses", "bank"):
        pnl = (
            c.execute("select public.finance_pnl_get(%s, %s, %s) as g", (m, m, s[who])).fetchone()["g"] or []
        )
        said = {}
        for x in file(c, s, who, m)["lines"]:
            if x["business"]:
                said[x["business"]] = said.get(x["business"], Decimal(0)) - Decimal(str(x["amount"]))
        want = {}
        for x in pnl:
            want[x["business"]] = want.get(x["business"], Decimal(0)) + Decimal(str(x["amount"])) * (
                1 if x["side"] == "income" else -1
            )
        assert {k: v for k, v in said.items() if v} == {k: v for k, v in want.items() if v}


def test_pay_is_one_entry_and_a_claim_paid_by_the_employer_is_settled_between_the_entities(c, s):
    m = s["month"][1]
    mail = "fintally-one@cornerstone.test"
    rows.a_person(c, mail, role="educator")
    staff = c.execute("select staff_id from pii.staff where email = %s", (mail,)).fetchone()["staff_id"]
    claim = c.execute(
        "insert into expense (tenant_id, campus_id, claimant_id, spent_on, amount, vendor, category, rule_version, status, paid_on, payment_mode, payment_ref, paid_by)"
        " values (%s, %s, %s, %s, 250, 'Made-up Shop', 'Fuel', 1, 'submitted', %s, 'With salary', 'UPI to Made Up Person N7', %s) returning id",
        (s["tenant"], s["campus"], staff, m, m.replace(day=28), staff),
    ).fetchone()["id"]
    c.execute(
        "insert into pii.finance_tag (tenant_id, expense_id, business, entity_id) values (%s, %s, 'transport', %s)",
        (s["tenant"], claim, s["buses"]),
    )
    c.execute(
        "insert into pii.payslip (tenant_id, staff_id, month, entity_id, business, monthly, days, pf, employer_pf, claims, claim_ids, paid_on, paid_ref, closed_at, closed_by)"
        " values (%s, %s, %s, %s, 'school', 20000, 30, 1800, 1900, 250, %s, %s, 'N7', now(), %s)",
        (s["tenant"], staff, m, s["bank"], [claim], m.replace(day=28), staff),
    )
    bank, buses = file(c, s, "bank", m), file(c, s, "buses", m)
    assert bank["by"][f"pay:{m:%Y-%m}"] == {
        "Salaries": 20000,
        "Employer's share of PF, ESI and LWF": 1900,
        "PF to pay": -3700,
        "Salaries to pay": -18200,
    }
    assert next(v for k, v in bank["by"].items() if k.startswith("pay-paid:")) == {
        "Salaries to pay": 18200,
        "School bank account": -18200,
    }
    assert bank["by"][f"claim-paid:{claim}"] == {
        f"Current account: {name(c, s, 'buses')}": 250,
        "School bank account": -250,
    }
    assert buses["by"][f"claim:{claim}"] == {"Claims: Fuel": 250, "Staff claims to pay": -250}
    assert buses["by"][f"claim-paid:{claim}"] == {
        "Staff claims to pay": 250,
        f"Current account: {name(c, s, 'bank')}": -250,
    }
    who = c.execute("select name from pii.staff where staff_id = %s", (staff,)).fetchone()["name"]
    assert "Made Up Person" not in str(bank["lines"]) and "Staff claim paid, N7" in str(bank["lines"])
    assert who not in str(bank["lines"]) + str(buses["lines"]) and str(staff) not in str(bank["lines"])


@pytest.mark.core
def test_a_closed_month_stays_and_what_moves_later_comes_once_in_the_next(c, s):
    first, second, third = (s["month"][n] for n in (3, 2, 1))
    fee = bus(c, s, 1000, first)
    refused(c, CLOSE, (s["buses"], first, 0, 0), "figures have changed")
    refused(c, CLOSE, (s["buses"], second, 0, 0), "cannot be closed yet")
    before = close(c, s, "buses", first)
    assert before["waits"] == []
    refused(c, CLOSE, (s["buses"], first, 0, 0), "already closed")
    # the fee is taken back, and one more of that month is added: the closed file does not move, the next one carries the difference
    bus(c, s, -1000, second, reverses=fee)
    bus(c, s, 400, first)
    kept = file(c, s, "buses", first)
    assert kept["closed"] and kept["lines"] == before["lines"]
    nxt = close(c, s, "buses", second)
    assert nxt["by"][f"fees:{first:%Y-%m}"] == {"Monthly services": 600, "Fees from parents": -600}
    late = [x for x in nxt["lines"] if x["key"] == f"fees:{first:%Y-%m}"]
    assert all(x["dated"] == str(second) and x["about"].startswith("Correction, first dated") for x in late)
    assert f"fees:{first:%Y-%m}" not in file(c, s, "buses", third)["by"]
    refused(c, "update pii.finance_file set lines = '[]' where entity_id = %s", (s["buses"],), ".")
    refused(c, "select public.finance_file_bank_set(%s)", (s["buses"],), "already closed")
    refused(c, "update pii.legal_entity set name = 'New name' where id = %s", (s["bank"],), "so it stays")


def test_what_a_month_waits_for(c, s):
    m, last = s["month"], s["month"][1]
    assert "early" in file(c, s, "buses", m[4])["waits"]
    assert "running" in file(c, s, "buses", m[0])["waits"] and "order" in file(c, s, "buses", last)["waits"]
    c.execute("update pii.legal_entity set takes_fees = false where id = %s", (s["bank"],))
    pay = paid(c, s, 100, m[3])
    unsaid = file(c, s, "buses", m[3])
    assert unsaid["waits"] == ["bank"] and str(pay) not in str(unsaid["lines"])
    c.execute("select public.finance_file_bank_set(%s)", (s["bank"],))
    lost = bus(c, s, 50, m[3])
    c.execute(
        "insert into pii.finance_tag (tenant_id, charge_id, business, why) values (%s, %s, 'transport', 'a test')",
        (s["tenant"], lost),
    )
    assert file(c, s, "buses", m[3])["waits"] == ["unsaid"]
    rows.a_person(c, "fintally-two@cornerstone.test", role="educator")
    staff = c.execute(
        "select staff_id from pii.staff where email = 'fintally-two@cornerstone.test'"
    ).fetchone()["staff_id"]
    c.execute(
        "select public.finance_salary_set(%s, %s, 9000, 'transport', null, %s, 'a test')",
        (staff, m[3], s["buses"]),
    )
    assert file(c, s, "buses", m[3])["waits"] == ["unsaid", "pay"]
    # a claim of before the books began, paid since, with no entity said: its money would be in no file
    c.execute(
        "with x as (insert into expense (tenant_id, campus_id, claimant_id, spent_on, amount, vendor, category, rule_version, status, paid_on, payment_mode, payment_ref, paid_by)"
        " values (%s, %s, %s, %s, 10, 'Made-up Shop', 'Fuel', 1, 'submitted', %s, 'UPI', 'N9', %s) returning id)"
        " select id from x",
        (s["tenant"], s["campus"], staff, m[4], m[2], staff),
    )
    c.execute(
        "insert into pii.finance_tag (tenant_id, expense_id, business, why) select tenant_id, id, 'clubs', 'a test' from expense where payment_ref = 'N9' and tenant_id = %s",
        (s["tenant"],),
    )
    c.execute(
        "insert into pii.finance_tag (tenant_id, charge_id, business, entity_id, why) values (%s, %s, 'transport', %s, 'a test')",
        (s["tenant"], lost, s["buses"]),
    )
    assert "unsaid" not in file(c, s, "bank", m[3])["waits"]
    c.execute(
        "insert into pii.finance_file (tenant_id, entity_id, month, lines, closed_by) values (%s, %s, %s, '[]', %s)",
        (s["tenant"], s["bank"], m[3], staff),
    )
    assert file(c, s, "bank", m[2])["waits"] == ["unsaid"]
    # as it is on live: the books start on 1 April 2027
    default = c.execute(
        "select column_default as d from information_schema.columns where table_name = 'legal_entity' and column_name = 'books_from'"
    ).fetchone()["d"]
    assert "2027-04-01" in default


@pytest.mark.core
def test_the_accountants_names_and_only_an_owner(c, s):
    c.execute("select public.finance_file_name_set(%s, 'Tuition', 'Fees A/c')", (s["buses"],))
    assert file(c, s, "buses", s["month"][1])["names"] == {"Tuition": "Fees A/c"}
    c.execute("select public.finance_file_name_set(%s, 'Tuition', '')", (s["buses"],))
    assert file(c, s, "buses", s["month"][1])["names"] == {}
    rows.asking_as(c, rows.a_person(c, "fintally-office@cornerstone.test", role="coordinator"))
    for sql, args in (
        ("select public.finance_file_get(%s)", (s["month"][1],)),
        (CLOSE, (s["buses"], s["month"][3], 0, 0)),
        ("select public.finance_file_bank_set(%s)", (s["buses"],)),
        ("select public.finance_file_name_set(%s, 'Tuition', 'x')", (s["buses"],)),
    ):
        refused(c, sql, args, "only a founder", psycopg.errors.InsufficientPrivilege)
    for role in ("app_web", "app_engine"):
        c.execute("savepoint r")
        c.execute(f"set local role {role}")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            c.execute("select * from pii.finance_file")
        c.execute("rollback to savepoint r")
