"""The balance sheet (supabase/migrations/20270626090000_finance_sheet.sql, ADR 0311): each company's sheet adds to zero and its profit is the profit and
loss's; fees owed and fees paid early are two lines; what one company owes the other is gone from the two together; opening balances must balance, and are
never changed in place; only an owner reads or writes any of it. Rows are made up and rolled back."""

import os
import random
from datetime import timedelta
from decimal import Decimal

import psycopg.errors
import pytest
from psycopg.types.json import Jsonb

from tests import rows
from tests import test_finance_tally as tally

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

c, s = tally.c, tally.s
OPEN = "select public.finance_opening_save(%s, %s, %s, %s)"
ENTRY = "select public.finance_entry_add(%s, %s, %s, %s, 'shared', null) as id"
KIND = "select public.finance_bank_kind(%s, %s, %s, %s, null)"


def sheet(c, month):
    g = c.execute("select public.finance_sheet_get(%s) as g", (month,)).fetchone()["g"]
    by = {}
    for x in g["lines"]:
        by.setdefault(x["entity"], {})[x["code"]] = Decimal(str(x["amount"]))
    assert all(sum(v.values()) == 0 for v in by.values()), (
        "what is owned is what is owed and the owners' money"
    )
    return g, by


def opened(c, s, who, **figures):
    """`who`'s balances on the last day before the month two back."""
    c.execute(OPEN, (s[who], s["month"][2] - timedelta(days=1), Jsonb(figures), None))


def in_bank(c, s, way, amount, day):
    """A line of a made-up account of `bank`, not yet explained."""
    account = c.execute(
        "select public.finance_bank_account_save(null, 'Made-up account', %s, %s, null) as id",
        (f"{random.randrange(10000):04d}", s["bank"]),
    ).fetchone()["id"]
    st = c.execute(
        "insert into fee_bank_statement (tenant_id, file_name, from_on, to_on, loaded_by, account_id, opens, closes) values (%s, 'x.csv', %s, %s, 'a test', %s, 0, %s) returning id",
        (s["tenant"], day, day, account, amount if way == "in" else -amount),
    ).fetchone()["id"]
    return c.execute(
        f"insert into pii.{'fee_bank_line' if way == 'in' else 'bank_out'} (tenant_id, statement_id, account_id, line_on, amount, narration, reference)"
        " values (%s, %s, %s, %s, %s, 'Made up', 'N1') returning id",
        (s["tenant"], st, account, day, amount),
    ).fetchone()["id"]


@pytest.mark.core
def test_opening_balances_must_balance_and_are_the_first_sheet(c, s):
    before = s["month"][3]
    day = s["month"][2] - timedelta(days=1)
    tally.refused(
        c, OPEN, (s["bank"], day, Jsonb({"bank": 100, "vendors": 30}), None), "owned is 70.* more than"
    )
    tally.refused(c, OPEN, (s["bank"], before, Jsonb({}), None), "last day of a month")
    tally.refused(c, OPEN, (s["bank"], day, Jsonb({"gold": 1}), None), "type each balance")
    tally.refused(c, OPEN, (s["bank"], day, Jsonb({"bank": "1"}), None), "type each balance")
    opened(c, s, "bank", bank=100, assets=50, vendors=30, kept=-10, owners=130)
    g, by = sheet(c, before)
    got = by[str(s["bank"])]
    assert (got["bank"], got["assets"], got["vendors"], got["kept"], got["owners"]) == (
        100,
        50,
        -30,
        10,
        -130,
    )
    assert "profit" not in got and str(s["buses"]) not in by
    e = next(x for x in g["entities"] if x["id"] == str(s["bank"]))
    assert e["from"] == str(s["month"][2])
    # its books now start there
    assert (
        c.execute("select books_from as b from pii.legal_entity where id = %s", (s["bank"],)).fetchone()["b"]
        == s["month"][2]
    )
    # said again: only with a reason, and the old ones are kept beside them
    tally.refused(c, OPEN, (s["bank"], day, Jsonb({"bank": 5, "owners": 5}), " "), "say why")
    c.execute(OPEN, (s["bank"], day, Jsonb({"bank": 5, "owners": 5}), "the accountant's final figures"))
    assert sheet(c, before)[1][str(s["bank"])].items() >= {"bank": 5, "owners": -5}.items()
    n = c.execute("select count(*) as n from pii.finance_journal where entity_id = %s", (s["bank"],))
    assert n.fetchone()["n"] == 3
    tally.refused(c, "update pii.finance_journal set note = 'x' where entity_id = %s", (s["bank"],), ".")


@pytest.mark.core
def test_a_month_of_everything_balances_and_agrees_with_the_profit_and_loss(c, s):
    m, last = s["month"][2], s["month"][1]
    opened(c, s, "bank", bank=1000, owners=1000)
    opened(c, s, "buses")
    first = sheet(c, m)[1].get(str(s["bank"]), {}).get("early", 0)
    # a bus fee paid with 300 over, into the other company's bank; and a second one asked for and not paid
    tally.bus(c, s, 1200, m)
    tally.paid(c, s, 1500, m.replace(day=9))
    tally.bus(c, s, 700, m)
    _, was = sheet(c, m)
    c.execute(
        "select public.finance_bill_add('Made-up Motors', 'Transport & fuel', 'M1', %s, %s, %s, 400, 0, 'transport', null, %s, null)",
        (m, m, m, s["buses"]),
    )
    c.execute(KIND, ("in", in_bank(c, s, "in", 5000, m), "loan_in", None))
    c.execute(KIND, ("in", in_bank(c, s, "in", 60, m), "interest_in", "school"))
    c.execute(KIND, ("out", in_bank(c, s, "out", 90, m), "owner_out", None))
    c.execute(ENTRY, (s["bank"], "depreciation", m, 25))
    g, by = sheet(c, m)
    bank, buses, both = by[str(s["bank"])], by[str(s["buses"])], by["all"]
    old = was[str(s["bank"])]
    assert bank["bank"] - old["bank"] == 5000 + 60 - 90
    assert (bank["loans"], bank["owners"], bank["assets"]) == (-5000, -910, -25)
    assert bank["profit"] - old.get("profit", 0) == -60 + 25
    assert buses["vendors"] == -400
    # the 300 over was no charge's that month: the family's money still, beside the 700 it owes, never taken off it
    assert buses["between"] == 1200 and buses["fees"] == 700 and bank["early"] - first == -300
    # the two together: what one owes the other is gone, and each fee line is the sum
    assert "between" not in both and both["vendors"] == bank.get("vendors", 0) - 400
    # the profit on the sheet is the profit and loss's, for each company
    for who, mine in (("bank", bank), ("buses", buses)):
        pnl = c.execute("select public.finance_pnl_get(%s, %s, %s) as g", (m, m, s[who])).fetchone()["g"]
        kept = [x for x in pnl if x["level"] not in ("asset", "advance")]
        said = sum(Decimal(str(x["amount"])) * (1 if x["side"] == "income" else -1) for x in kept)
        assert -mine.get("profit", 0) == said
    # interest is the bank's, not a fee a parent owes, in the accountant's file too
    f = tally.file(c, s, "bank", m)
    assert {"School bank account": 60, "Interest from the bank": -60} in f["by"].values()
    assert {"School bank account": 5000, "Loans": -5000} in f["by"].values()
    # next month: a fee paid before it is due is owed to the family, never taken off what others owe
    tally.paid(c, s, 5000, last)
    after = sheet(c, last)[1]["all"]
    assert after["early"] < 0 and after.get("fees", 0) >= 0
    names = {(x["code"], x["side"]): x["name"] for x in g["lines"] if x["entity"] == str(s["buses"])}
    assert names[("between", "own")] == "Owed by our other company"


@pytest.mark.core
def test_the_accountants_entries_and_only_an_owner(c, s):
    m = s["month"][2]
    tally.refused(c, ENTRY, (s["bank"], "tax", m, 10), "opening balances first")
    opened(c, s, "bank", bank=10, owners=10)
    tally.refused(c, ENTRY, (s["bank"], "tax", s["month"][3], 10), "after the books start")
    tally.refused(c, ENTRY, (s["bank"], "gift", m, 10), "what the entry is")
    tally.refused(c, ENTRY, (s["bank"], "tax", m, 0), "type the amount")
    was = sheet(c, m)[1][str(s["bank"])]
    made = c.execute(ENTRY, (s["bank"], "tax", m, 40)).fetchone()["id"]
    now = sheet(c, m)[1][str(s["bank"])]
    assert now.get("tax", 0) - was.get("tax", 0) == -40
    pnl = c.execute("select public.finance_pnl_get(%s, %s, %s) as g", (m, m, s["bank"])).fetchone()["g"]
    assert [x["amount"] for x in pnl if x["level"] == "tax"] == [40]
    got = c.execute(
        "select public.finance_entries_get(%s, %s, %s, 'Income tax') as g", (m, m, s["bank"])
    ).fetchone()["g"]
    assert len(got) == 1
    # the accountant's own entries are in Tally already
    assert "Income tax" not in str(tally.file(c, s, "bank", m)["lines"])
    undo = "select public.finance_entry_undo(%s, %s)"
    tally.refused(c, undo, (made, ""), "say why")
    c.execute(undo, (made, "typed twice"))
    tally.refused(c, undo, (made, "again"), "already taken back")
    assert sheet(c, m)[1][str(s["bank"])] == was
    # a closed month holds the day the books start
    c.execute(
        "insert into pii.finance_file (tenant_id, entity_id, month, lines, closed_by) select %s, %s, %s, '[]', id from staff where tenant_id = %s limit 1",
        (s["tenant"], s["bank"], m, s["tenant"]),
    )
    tally.refused(
        c, OPEN, (s["bank"], s["month"][1] - timedelta(days=1), Jsonb({}), "later"), "closed already"
    )
    rows.asking_as(c, rows.a_person(c, "finsheet-office@cornerstone.test", role="coordinator"))
    for sql, args in (
        ("select public.finance_sheet_get(%s)", (m,)),
        (OPEN, (s["bank"], m, Jsonb({}), None)),
        (ENTRY, (s["bank"], "tax", m, 1)),
        (undo, (made, "x")),
    ):
        tally.refused(c, sql, args, "only a founder", psycopg.errors.InsufficientPrivilege)
    for role in ("app_web", "app_engine"):
        c.execute("savepoint r")
        c.execute(f"set local role {role}")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            c.execute("select * from pii.finance_journal")
        c.execute("rollback to savepoint r")


def test_a_bill_paid_from_the_other_companys_account_is_owed_between_the_two(c, s):
    m = s["month"][2]
    opened(c, s, "bank", bank=1000, owners=1000)
    opened(c, s, "buses")
    was = sheet(c, m)[1]
    bill = c.execute(
        "select public.finance_bill_add('Made-up Motors', 'Transport & fuel', 'M1', %s, %s, %s, 400, 0, 'transport', null, %s, null) as id",
        (m, m, m, s["buses"]),
    ).fetchone()["id"]
    line = in_bank(c, s, "out", 400, m)
    assert next(x for x in sheet(c, m)[0]["entities"] if x["id"] == str(s["bank"]))["bank"]["open"] == 1
    c.execute("select public.finance_bank_settle(%s, %s, '{}', null)", (line, [bill]))
    g, by = sheet(c, m)
    bank, buses = by[str(s["bank"])], by[str(s["buses"])]
    assert bank["bank"] - was[str(s["bank"])]["bank"] == -400 and "bank" not in buses
    assert buses["between"] == -400 and "between" not in by["all"] and "vendors" not in buses
    # the statement stops before the month does, so its balance is not set against the month's
    said = next(x for x in g["entities"] if x["id"] == str(s["bank"]))["bank"]
    assert said["short"] == 1 and said["open"] == 0
    f = tally.file(c, s, "bank", m)["by"][f"bill-paid:{bill}"]
    assert f == {f"Current account: {tally.name(c, s, 'buses')}": 400, "School bank account": -400}


def test_advances_have_their_own_line_and_a_later_opening_takes_in_the_entries_before_it(c, s):
    m = s["month"][2]
    opened(c, s, "bank", advances=70, assets=100, fees=5, owners=175)
    c.execute(ENTRY, (s["bank"], "depreciation", m, 25))
    g, by = sheet(c, m)
    assert by[str(s["bank"])]["advances"] == 70 and "between" not in by[str(s["bank"])]
    assert by[str(s["bank"])]["assets"] == 75
    assert "fees_then" in next(x for x in g["entities"] if x["id"] == str(s["bank"]))
    # restated a month on, the balances hold that depreciation already
    c.execute(OPEN, (s["bank"], s["month"][1] - timedelta(days=1), Jsonb({"assets": 75, "owners": 75}), "x"))
    assert sheet(c, m)[1][str(s["bank"])]["assets"] == 75
    tally.refused(c, ENTRY, (s["bank"], "tax", s["month"][1], Decimal("NaN")), "type the amount")


def test_money_in_set_aside_and_not_explained_is_still_to_explain(c, s):
    m = s["month"][2]
    opened(c, s, "bank", bank=1, owners=1)
    line = in_bank(c, s, "in", 500, m)
    left = lambda: next(x for x in sheet(c, m)[0]["entities"] if x["id"] == str(s["bank"]))["bank"]["open"]  # noqa: E731
    assert left() == 1
    c.execute(KIND, ("in", line, "loan_in", None))
    assert left() == 0
    c.execute("select public.finance_bank_undo('in', %s, 'a test')", (line,))
    assert left() == 1
