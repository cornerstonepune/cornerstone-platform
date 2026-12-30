"""The bank, both ways (supabase/migrations/20270625090000_finance_bank.sql, ADR 0310): a statement of a named account is held whole or not at all, what the
console holds adds up to the bank's own balance, every line a founder explains is explained for its whole amount and once, and money out is read only by an
owner. Rows are made up and rolled back."""

import os
import random
from datetime import date
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from engine.fees import tally
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

HEAD = "S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )"
BILL = "select public.finance_bill_add(%s, 'Rent', %s, %s, %s, %s, %s, 0, 'school', null, %s, null) as id"
SETTLE = "select public.finance_bank_settle(%s, %s, %s, %s)"
SPEND = "select public.finance_bank_spend(%s, %s, %s, null, 'school', null, 0, null) as id"
KIND = "select public.finance_bank_kind(%s, %s, %s, %s, null)"
UNDO = "select public.finance_bank_undo(%s, %s, %s)"


def statement(*lines, opens=1000, title="", newest_first=False):
    """Lines of (day, signed amount, narration, reference), with the running balance the bank would print."""
    out, balance = [], Decimal(opens)
    for n, (day, amount, narration, ref) in enumerate(lines, 1):
        balance += Decimal(str(amount))
        paid, got = (f"{-amount}", "") if amount < 0 else ("", f"{amount}")
        out.append(f"{n},{day},{day},{ref},{narration},{paid},{got},{balance}")
    return "\n".join(
        [title or "Account Number,XXXXXXXX" + (OF[0]), HEAD, *(out[::-1] if newest_first else out)]
    )


OF = ["4321"]  # the last digits the made-up statement says it is of
DEC = [
    ("05/12/2026", 500, "UPI made up payer", "UTRMADEUP001"),
    ("06/12/2026", -200, "Made-up electric co", "UTRMADEUP002"),
    ("06/12/2026", -50, "Bank charge", ""),
    ("06/12/2026", -50, "Bank charge", ""),
]


# reading the file: whole, or not at all


@pytest.mark.parametrize("newest_first", [False, True])
def test_a_statement_is_read_both_ways_with_the_banks_balance(newest_first):
    got = tally.read_account(statement(*DEC, newest_first=newest_first, title="Account Number,XXXXXXXX4321"))
    assert (got.opens, got.closes, got.last4) == (1000, 1200, "4321")
    assert [x.amount for x in got.came_in] == [500]
    assert sorted(x.amount for x in got.went_out) == [50, 50, 200]


def test_money_in_then_out_on_two_days_reads_by_its_dates():
    lines = [("05/12/2026", 100, "In", ""), ("06/12/2026", -100, "Out", "")]
    for newest_first in (False, True):
        got = tally.read_account(statement(*lines, opens=0, newest_first=newest_first))
        assert (got.opens, got.closes) == (0, 0)


def test_an_overdrawn_balance_and_a_totals_row_are_read():
    text = "Date,Narration,Debit,Credit,Balance\n01/12/2026,A,300,,100.00 Dr\n02/12/2026,B,-,150,50.00 Cr\n,Total,300,150,"
    got = tally.read_account(text)
    assert (got.opens, got.closes) == (200, 50)


@pytest.mark.parametrize(
    ("text", "words"),
    [
        (
            statement(*DEC).replace("\n3,06/12/2026", "\n#3,06/12/2026").replace(",50,,1250", ",55,,1250"),
            "balance does not follow at row 5",
        ),
        (
            "\n".join(x for i, x in enumerate(statement(*DEC).split("\n")) if i != 3),
            "balance does not follow",
        ),
        (statement(*DEC).replace("05/12/2026", "5th Dec"), "row 3 of the file does not read"),
        (statement(*DEC).replace(",500,", ",five hundred,"), "row 3 of the file does not read"),
        ("Date,Amount\n01/12/2026,5", "needs a row of headings"),
        (HEAD, "no lines"),
        (statement(*DEC) + "\n5,,,,No date,20,,1180", "row 7 of the file does not read"),
    ],
)
def test_a_file_with_a_line_missing_or_changed_is_refused(text, words):
    with pytest.raises(ValueError, match=words):
        tally.read_account(text)


# the database


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    t = rows.tenant(c)
    owner = rows.a_person(c, "bank-owner@cornerstone.test", role="owner")
    rows.asking_as(c, owner)
    if c.execute("select 1 from fee_plan where tenant_id = %s", (t,)).fetchone() is None:
        pytest.skip("the school has no fee plan")
    entity = one(c, "select public.finance_entity_save(null, 'Made Up Bank Trust', null)")
    last4 = OF[0] = f"{random.randrange(10000):04d}"
    account = one(
        c, "select public.finance_bank_account_save(null, 'Made-up account', %s, %s, null)", last4, entity
    )
    return {"tenant": t, "owner": owner, "entity": entity, "account": account, "last4": last4}


def one(c, sql, *args):
    return next(iter(c.execute(sql, args).fetchone().values()))


def load(c, s, text):
    return tally.load(c, "made-up.csv", text, by="office@cornerstone.test", account=str(s["account"]))


def page(c):
    return one(c, "select public.finance_bank_get()")


def account(c, s):
    return next(a for a in page(c)["accounts"] if a["id"] == str(s["account"]))


def mine(c, s, way):
    return sorted(
        (x for x in page(c)[way] if x["account"] == "Made-up account"), key=lambda x: (x["amount"], x["id"])
    )


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def test_every_line_is_held_once_and_adds_up_to_the_banks_balance(c, s):
    got = load(c, s, statement(*DEC))
    assert (got["new"], got["out"], got["out_new"]) == (
        1,
        3,
        3,
    )  # the same charge twice in a day is two lines
    a = account(c, s)
    assert (a["opens"], a["closes"], a["came_in"], a["went_out"], a["missing"]) == (1000, 1200, 500, 300, 0)
    # the next file begins inside this one: only its new lines are kept
    got = load(c, s, statement(*DEC, ("07/12/2026", -100, "Made-up diesel", "")))
    assert (got["new"], got["out_new"], account(c, s)["missing"]) == (0, 1, 0)
    # a file with days missing before it: said to be missing, to the rupee
    load(c, s, statement(("20/12/2026", 10, "Made-up interest", ""), opens=1500))
    assert account(c, s)["missing"] == 400


def test_a_file_of_another_account_or_a_broken_one_changes_nothing(c, s):
    other = f"{(int(s['last4']) + 1) % 10000:04d}"
    with pytest.raises(ValueError, match="this file is of an account ending"):
        load(c, s, statement(*DEC, title=f"Account Number,12345678{other}"))
    with pytest.raises(ValueError, match="choose the bank account"):
        tally.load(c, "x.csv", statement(*DEC), by="a@b.test", account="00000000-0000-0000-0000-000000000000")
    assert account(c, s)["closes"] is None


def test_a_line_first_loaded_without_its_account_takes_it(c, s):
    text = statement(("05/12/2026", 500, "UPI made up payer", f"UTR{s['last4']}001"))
    tally.store(c, "old.csv", *tally.read_statement(text), by="office@cornerstone.test")
    assert load(c, s, text)["new"] == 0
    assert (account(c, s)["came_in"], account(c, s)["missing"]) == (500, 0)


def test_a_line_pays_bills_already_entered_for_its_whole_amount(c, s):
    load(c, s, statement(("06/12/2026", -300, "Made-up landlord", "UTRRENT001")))
    out = mine(c, s, "out")[0]["id"]
    day = date(2026, 12, 1)
    a, b = (
        one(c, BILL, "Made-up landlord", no, day, day, day, n, s["entity"])
        for no, n in (("A1", 100), ("A2", 200))
    )
    refused(c, SETTLE, (out, [a], [], 0), "add up to 100.00, and the bank paid 300.00")
    refused(c, SETTLE, (out, [], [], 0), "choose the bill")
    c.execute(SETTLE, (out, [a, b], [], 0))
    paid = c.execute(
        "select paid_on, paid_ref from pii.finance_bill where id = any (%s)", ([a, b],)
    ).fetchall()
    assert {(x["paid_on"], x["paid_ref"]) for x in paid} == {(date(2026, 12, 6), "UTRRENT001")}
    assert mine(c, s, "out") == []
    refused(c, SETTLE, (out, [a, b], [], 0), "already explained")
    # undone: the line is open again, and so are the bills it marked paid
    c.execute(UNDO, ("out", out, "a test"))
    paid = "select count(*) from pii.finance_bill where id = any (%s) and paid_on is not null"
    assert one(c, paid, [a, b]) == 0
    c.execute(SETTLE, (out, [a, b], [], 0))
    c.execute(UNDO, ("out", out, "a test"))
    # a bill marked paid by hand stays so, and is still found in the bank
    for x in (a, b):
        c.execute("select public.finance_bill_pay(%s, '2026-12-05', 'by hand', 0)", (x,))
    c.execute(SETTLE, (out, [a, b], [], 0))


def test_a_payment_far_short_of_a_bill_is_not_taken_as_tax_kept_back(c, s):
    load(c, s, statement(("06/12/2026", -100, "Made-up small payment", "")))
    day = date(2026, 12, 1)
    bill = one(c, BILL, "Made-up big vendor", "B1", day, day, day, 10000, s["entity"])
    refused(c, SETTLE, (mine(c, s, "out")[0]["id"], [bill], [], 9900), "by more than any tax")


def test_the_same_file_or_alert_with_no_account_said_adds_nothing(c, s):
    text = statement(*DEC)
    load(c, s, text)
    with pytest.raises(ValueError, match="choose the bank account"):
        tally.load(c, "again.csv", text, by="office@cornerstone.test")
    line = tally.read_account(text).came_in
    assert tally.store(c, "alerts", line, 0, by=tally.ALERT_BY)["new"] == 0
    assert (load(c, s, text)["new"], account(c, s)["missing"]) == (0, 0)


def test_a_file_that_does_not_say_its_account_is_refused(c, s):
    with pytest.raises(ValueError, match="does not say which account"):
        load(c, s, statement(*DEC, title="A made-up statement"))


def test_an_expense_first_seen_in_the_bank_is_a_paid_bill_and_undoing_it_cancels_it(c, s):
    load(c, s, statement(*DEC))
    first, second, power = (x["id"] for x in mine(c, s, "out"))
    for x in (first, second):  # two of the same amount to the same vendor are two bills
        c.execute(SPEND, (x, "Made-up bank", "Bank charges"))
    bill = one(c, SPEND, power, "Made-up electric co", "Electricity & water")
    got = c.execute(
        "select amount, paid_on, paid_ref, entity_id, for_month from pii.finance_bill where id = %s", (bill,)
    ).fetchone()
    assert tuple(got.values()) == (200, date(2026, 12, 6), "UTRMADEUP002", s["entity"], date(2026, 12, 1))
    pnl = one(c, "select public.finance_pnl_get('2026-12-01', '2026-12-01', %s)", s["entity"])
    assert {x["head"]: x["amount"] for x in pnl} == {"Bank charges": 100, "Utilities": 200}
    refused(c, "select public.finance_bill_cancel(%s, 'no')", (bill,), "already paid")
    refused(c, UNDO, ("out", power, " "), "say why")
    c.execute(UNDO, ("out", power, "wrong vendor"))
    assert (
        one(c, "select cancelled_why from pii.finance_bill where id = %s", bill)
        == "Undone in the bank: wrong vendor"
    )
    assert mine(c, s, "out")[0]["id"] == power
    c.execute(SPEND, (power, "Made-up electric co", "Electricity & water"))
    refused(c, SPEND, (power, "Again", "Rent"), "already explained")


def test_the_next_line_to_a_known_vendor_starts_from_the_last_bill(c, s):
    load(
        c,
        s,
        statement(
            ("06/12/2026", -200, "NEFT-MADE-UP ELECTRIC CO-1", ""),
            ("07/12/2026", -90, "NEFT-MADE-UP ELECTRIC CO-2", ""),
        ),
    )
    later, first = (x["id"] for x in mine(c, s, "out"))
    c.execute(SPEND, (first, "Made-up electric co", "Electricity & water"))
    assert next(x for x in mine(c, s, "out") if x["id"] == later)["guess"]["kind"] == "Electricity & water"


def test_money_in_that_is_no_fee_is_named_and_only_income_counts_as_income(c, s):
    load(
        c,
        s,
        statement(("05/12/2026", 500, "Made-up interest", ""), ("05/12/2026", 9000, "Made-up owner", "")),
    )
    interest, owner = (
        one(c, "select id from pii.fee_bank_line where account_id = %s and amount = %s", s["account"], n)
        for n in (500, 9000)
    )
    refused(c, KIND, ("in", interest, "interest_in", None), "choose the business")
    refused(c, KIND, ("in", interest, "own_out", None), "choose what the line was")
    c.execute(KIND, ("in", interest, "interest_in", "school"))
    c.execute(KIND, ("in", owner, "owner_in", None))
    pnl = one(c, "select public.finance_pnl_get('2026-12-01', '2026-12-01', %s)", s["entity"])
    assert [(x["side"], x["head"], x["amount"]) for x in pnl] == [("income", "Interest from the bank", 500)]
    listed = one(
        c,
        "select public.finance_entries_get('2026-12-01', '2026-12-01', %s, 'Interest from the bank')",
        s["entity"],
    )
    assert [(x["who"], x["amount"]) for x in listed] == [("Made-up interest", 500)]
    # off the office's list; undone, it comes back to the founders'
    assert (
        one(
            c,
            "select count(*) from fee_bank_match where line_id = any (%s) and payment_id is null",
            [interest, owner],
        )
        == 2
    )
    c.execute(UNDO, ("in", interest, "a test"))
    assert [x["id"] for x in mine(c, s, "in")] == [str(interest)]


def test_a_line_and_what_was_said_of_it_are_never_edited(c, s):
    load(c, s, statement(*DEC))
    out = mine(c, s, "out")[0]["id"]
    c.execute(KIND, ("out", out, "cash_out", None))
    refused(c, "update pii.bank_out set amount = 1 where id = %s", (out,), "never changed")
    refused(c, "delete from pii.bank_use where out_id = %s", (out,), "never deleted")
    refused(c, "update pii.bank_use set amount = 1 where out_id = %s", (out,), "never changed")


def test_an_account_with_statements_keeps_its_number_and_company(c, s):
    save = "select public.finance_bank_account_save(%s, %s, %s, %s, null)"
    load(c, s, statement(*DEC))
    c.execute(save, (s["account"], "Renamed", s["last4"], s["entity"]))
    refused(
        c,
        save,
        (s["account"], "Renamed", "0000" if s["last4"] != "0000" else "0001", s["entity"]),
        "only its name can change",
    )
    refused(c, save, (None, "Twice", s["last4"], s["entity"]), "already on the list")


def test_only_an_owner_reads_or_explains_money_out(c, s):
    load(c, s, statement(*DEC))
    out = mine(c, s, "out")[0]["id"]
    office = rows.a_person(c, "bank-office@cornerstone.test", role="coordinator")
    c.execute(  # a role reaches the accounts only once it is granted, as every live sign-in's is
        "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
        " select tenant_id, id, role_code, '2026-01-01', 'test' from staff s where id = %s"
        " and not exists (select from staff_role_grant g where g.staff_id = s.id and g.role_code = s.role_code)",
        (office["ask_as"],),
    )
    rows.asking_as(c, office)
    assert one(c, "select count(*) from public.fee_bank_accounts() where id = %s", s["account"]) == 1
    for sql, args in (
        ("select public.finance_bank_get()", ()),
        (SETTLE, (out, [], [], 0)),
        (SPEND, (out, "x", "Rent")),
        (KIND, ("out", out, "cash_out", None)),
        (UNDO, ("out", out, "x")),
        ("select public.finance_bank_account_save(null, 'x', '1234', %s, null)", (s["entity"],)),
    ):
        refused(c, sql, args, "only a founder", psycopg.errors.InsufficientPrivilege)
    for table in ("bank_account", "bank_out", "bank_use"):
        assert one(c, "select has_table_privilege('app_web', %s, 'select')", f"pii.{table}") is False
