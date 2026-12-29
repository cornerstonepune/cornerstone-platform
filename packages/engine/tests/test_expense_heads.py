"""One list of expense heads (supabase/migrations/20270622090000_expense_heads.sql, ADR 0306): every name a cost can carry stands under one head with a
level, a name under none is a cost all the same, a salary falls under the work it is for, and the accountant's file keeps what was bought to keep apart from
the expenses. Rows are made up and rolled back."""

import json
import os
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db, settings
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ADD = "select public.finance_bill_add(%s, %s, null, '2027-06-03', '2027-06-10', '2027-06-01', %s, 0, 'school', null, %s, null)"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "heads-owner@cornerstone.test", role="owner"))
    entity = c.execute(
        "select public.finance_entity_save(null, 'Made Up Heads Trust', null) as id"
    ).fetchone()["id"]
    return {"tenant": t, "entity": entity}


def refused(c, sql, args, words):
    c.execute("savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


LEVELS = {"teaching", "children", "campus", "central", "depreciation", "interest", "tax", "asset", "advance"}


def lines(c, s, month="2027-06-01"):
    return c.execute(
        "select public.finance_pnl_get(%s, %s, %s) as g", (month, month, s["entity"])
    ).fetchone()["g"]


def add(c, s, kind, amount):
    c.execute(ADD, (f"Made-up {kind}", kind, amount, s["entity"]))


def test_every_claim_category_and_bill_kind_has_exactly_one_head(c, s):
    heads = settings.config(c, "finance.heads", [])
    assert {h["level"] for h in heads} <= LEVELS
    for k in ("kinds", "claims", "salary"):
        names = [n for h in heads for n in h.get(k, [])]
        assert len(names) == len(set(names)), f"a name of {k} stands under two heads"
    under = {n for h in heads for n in h.get("claims", [])}
    # said as unclear by the person who claimed it, so it is shown as not sorted
    assert set(settings.config(c, "money.categories", [])) - under == {"Other / unclear"}
    assert settings.config(c, "finance.bill_kinds", None) is None


def test_a_cost_stands_under_its_head_and_a_name_under_none_is_still_a_cost(c, s):
    add(c, s, "Books & materials", 100)
    add(c, s, "Rent", 1000)
    add(c, s, "Furniture & equipment", 5000)
    got = {x["what"]: (x["head"], x["level"], x["amount"]) for x in lines(c, s)}
    assert got == {
        "Books & materials": ("Teaching materials", "children", 100),
        "Rent": ("Rent", "campus", 1000),
        "Furniture & equipment": ("Furniture, computers and equipment", "asset", 5000),
    }
    refused(c, ADD, ("X", "Other", 100, s["entity"]), "what the bill is for")
    # the head is taken off the list after the bill was entered; and a name put under two heads counts once
    heads = [h for h in settings.config(c, "finance.heads", []) if h["head"] != "Teaching materials"]
    heads.append({"head": "Rent again", "level": "central", "kinds": ["Rent"]})
    c.execute("update config set value = %s where key = 'finance.heads'", (json.dumps(heads),))
    got = {x["what"]: (x["head"], x["level"], x["amount"]) for x in lines(c, s)}
    assert got["Books & materials"] == ("Not sorted yet", "central", 100)
    assert got["Rent"] == ("Rent", "campus", 1000)


@pytest.mark.parametrize(
    "level, head",
    [
        ("teaching", "Teachers"),
        ("campus", "Campus staff"),
        ("central", "Office staff"),
        (None, "Not sorted yet"),
    ],
)
def test_a_salary_falls_under_the_work_it_is_for(c, s, level, head):
    rows.a_person(c, "heads-one@cornerstone.test", role="educator")
    staff = c.execute("select staff_id from pii.staff where email = 'heads-one@cornerstone.test'").fetchone()[
        "staff_id"
    ]
    month = c.execute(
        "select date_trunc('month', internal.school_day(%s, now()))::date as m", (s["tenant"],)
    ).fetchone()["m"]
    set_ = "select public.finance_salary_set(%s, %s, 30000, 'school', null, %s, 'a test letter', %s)"
    refused(c, set_, (staff, month, s["entity"], "other"), "what their work is")
    c.execute(set_, (staff, month, s["entity"], level))
    c.execute("select public.finance_pay_start(%s)", (month,))
    c.execute(
        "select public.finance_pay_close(%s, %s, internal.school_day(%s, now()), 'NEFT 1', 30000)",
        (month, s["entity"], s["tenant"]),
    )
    assert [(x["what"], x["head"], Decimal(x["amount"])) for x in lines(c, s, month)] == [
        ("Salaries", head, 30000)
    ]


def test_the_accountants_file_keeps_what_was_bought_to_keep_out_of_the_expenses(c, s):
    add(c, s, "Rent", 1000)
    add(c, s, "Furniture & equipment", 5000)
    got = c.execute(
        "select ledger, grp, amount from internal.finance_book(%s, '2027-06-01', '2027-06-01')",
        (s["entity"],),
    ).fetchall()
    grp = {r["ledger"]: r["grp"] for r in got}
    assert grp["Rent"] == "Indirect Expenses"
    assert grp["Furniture & equipment"] == "Fixed Assets"
    assert sum(r["amount"] for r in got) == 0
