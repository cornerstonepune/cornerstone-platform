"""The bank statement tally (#1051, ADR 0144): a made-up ICICI statement is read (title rows, withdrawals skipped,
amounts with commas and a rupee sign, a date or amount that does not read counted), its money-in lines are kept once
however often it is uploaded, a payment is proposed only when exactly one standing transfer or cheque has the same
amount within `match_days`, and the live check counts what is matched, set aside, open and unlisted. Every person
and amount is made up; rolled back."""

import os
from datetime import date, timedelta
from decimal import Decimal

import psycopg
import pytest

from engine.core import db
from engine.fees import tally
from tests import fee_bank, fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PAID = date(2027, 6, 10)


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        s["days"] = c.execute("select match_days from fee_plan where id = %s", (s["plan"],)).fetchone()[
            "match_days"
        ]
        yield c, s
        c.rollback()


def _day(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def test_a_statement_reads_its_money_in_lines_and_counts_the_rows_that_do_not_read():
    text = fee_bank.statement(
        ("10/06/2027", "12,500.00", "NEFT made up payer", "UTR1"),
        ("10/06/2027", "", "Withdrawal for a made-up bill", "CHQ9", "2,000.00"),
        ("10/06/2027", "0.00", "Zero", ""),
        ("11-06-2027", "₹ 3,000", "Cheque deposit", "000123"),
        ("31/02/2027", "500", "A date that is not a day", ""),
        ("12/06/2027", "abc", "An amount that is not a number", ""),
    )
    got, unread = tally.read_statement(text)
    assert unread == 2
    assert got == [
        tally.BankLine(date(2027, 6, 10), Decimal("12500.00"), "NEFT made up payer", "UTR1"),
        tally.BankLine(date(2027, 6, 11), Decimal("3000"), "Cheque deposit", "000123"),
    ]


def test_a_file_without_date_and_money_in_headings_is_refused_in_words():
    with pytest.raises(ValueError, match="the statement has no date and money-in columns"):
        tally.read_statement("Name,Amount\nA,10\n")


def test_a_statement_is_kept_once_and_proposes_only_the_one_payment_of_the_amount_within_the_days(school):
    c, s = school
    f, m = s["family"], s["days"]
    p1 = fee_rows.a_payment(c, s, f, 12500, PAID, "transfer", "UTR1")
    p2 = fee_rows.a_payment(c, s, f, 3000, PAID, "cheque", "000123")
    fee_rows.a_payment(c, s, f, 4000, PAID)
    fee_rows.a_payment(c, s, f, 900, PAID, ref="UTR2")
    fee_rows.a_payment(c, s, f, 900, PAID, ref="UTR3")
    text = fee_bank.statement(
        (_day(PAID), "12,500.00", "NEFT made up payer", "UTR1"),
        (_day(PAID - timedelta(days=m)), "3,000.00", "Cheque deposit", "000123"),  # the edge, and before it
        (_day(PAID + timedelta(days=m + 1)), "4,000.00", "A day too far", ""),
        (_day(PAID), "777.00", "No payment of this amount", ""),
        (_day(PAID), "900.00", "Two payments of this amount", ""),
    )
    got = tally.load(c, "june.csv", text, by="a test")
    assert (got["lines"], got["new"], got["already"], got["unread"], got["proposed"], got["open"]) == (
        5, 5, 0, 0, 2, 3,
    )  # fmt: skip
    proposed = {
        r["amount"]: r["proposed_payment_id"]
        for r in c.execute("select amount, proposed_payment_id from pii.fee_bank_line").fetchall()
    }
    assert proposed == {
        Decimal("12500"): p1,
        Decimal("3000"): p2,
        Decimal("4000"): None,
        Decimal("777"): None,
        Decimal("900"): None,
    }
    again = tally.load(c, "june-again.csv", text, by="a test")
    assert (again["lines"], again["new"], again["already"], again["open"]) == (5, 0, 5, 3)
    assert c.execute("select count(*) as n from pii.fee_bank_line").fetchone()["n"] == 5
    assert c.execute("select count(*) as n from fee_bank_match").fetchone()["n"] == 0  # a person confirms


def test_the_check_counts_matched_set_aside_and_open_lines_and_transfers_with_no_bank_line(school):
    c, s = school
    t, f = s["tenant"], s["family"]
    paid = fee_rows.a_payment(c, s, f, 12500, PAID, "transfer", "UTR1")
    fee_rows.a_payment(c, s, f, 6100, PAID, "cheque", "000555")  # on the statement's dates, no bank line
    fee_rows.a_payment(c, s, f, 6200, date(2027, 7, 20), "transfer", "UTR9")  # after the last statement line
    fee_rows.a_payment(c, s, f, 6300, PAID, "cash", "R-1")  # cash is never on a bank statement
    text = fee_bank.statement(
        (_day(PAID), "12,500.00", "NEFT made up payer", "UTR1"),
        (_day(PAID), "250.00", "A made-up donation", ""),
        (_day(PAID + timedelta(days=1)), "999.00", "Nothing to match", ""),
    )
    tally.load(c, "june.csv", text, by="a test")
    lines = {r["amount"]: r["id"] for r in c.execute("select id, amount from pii.fee_bank_line").fetchall()}
    c.execute(
        "insert into fee_bank_match (tenant_id, line_id, payment_id, matched_by) values (%s, %s, %s, 'a test')",
        (t, lines[Decimal("12500")], paid),
    )
    c.execute(
        "insert into fee_bank_match (tenant_id, line_id, note, matched_by) values (%s, %s, 'a gift', 'a test')",
        (t, lines[Decimal("250")]),
    )
    ok, line = tally.check_bank(c, t)
    assert ok
    assert line == (
        "PASS bank-tally: 3 lines: 1 matched, 1 set aside, 1 open for a person; 1 recorded transfers with no bank"
        " line, listed"
    )


def _match(c, s, line, *payments, note=None):
    return c.execute(
        "insert into fee_bank_match (tenant_id, line_id, payment_id, note, matched_by)"
        " select %s, %s, p, %s, 'a test' from unnest(%s::uuid[]) p",
        (s["tenant"], line, note, list(payments)),
    )


def _refused(c, words, error, *args):
    with pytest.raises(error, match=words), c.transaction():
        _match(c, *args)


def test_one_deposit_is_several_fees_only_when_they_add_up_to_it(school):
    """ADR 0312: all of it in one go, to the paisa; a payment and a line are each spent once."""
    c, s = school
    f = s["family"]
    one = fee_rows.a_payment(c, s, f, 12500, PAID, "transfer", "UTRTWO1")
    two = fee_rows.a_payment(c, s, f, 7500.50, PAID, "transfer", "UTRTWO1")
    other = fee_rows.a_payment(c, s, f, 500, PAID, "transfer", "UTRTWO2")
    cash = fee_rows.a_payment(c, s, f, 7500.50, PAID, "cash", "R-1")
    text = fee_bank.statement(
        (_day(PAID), "20,000.50", "NEFT made up payer UTRTWO1", ""),
        (_day(PAID), "500.00", "NEFT made up payer again", ""),
    )
    tally.load(c, "june.csv", text, by="a test")
    lines = {r["amount"]: r["id"] for r in c.execute("select id, amount from pii.fee_bank_line").fetchall()}
    big, small = lines[Decimal("20000.50")], lines[Decimal("500")]
    said, done = psycopg.errors.RaiseException, psycopg.errors.UniqueViolation
    _refused(c, "add up to it", said, s, big, one)
    _refused(c, "add up to it", said, s, big, one, two, other)
    _refused(c, "add up to it", said, s, big, one, cash)
    _match(c, s, big, one, two)
    _refused(c, "already matched", done, s, big, other)
    _refused(c, "", psycopg.errors.Error, s, small, two)
    with pytest.raises(done), c.transaction():
        c.execute(
            "insert into fee_bank_match (tenant_id, line_id, note, matched_by) values (%s, %s, 'no', 'a test')",
            (s["tenant"], big),
        )
    ok, line = tally.check_bank(c, s["tenant"])
    assert ok
    assert "2 lines: 1 matched, 0 set aside, 1 open" in line


def test_a_line_set_aside_can_still_become_a_fee(school):
    c, s = school
    paid = fee_rows.a_payment(c, s, s["family"], 12500, PAID, "transfer", "UTRLATE")
    tally.load(
        c,
        "june.csv",
        fee_bank.statement((_day(PAID + timedelta(days=200)), "12,500.00", "Who is this", "")),
        by="a test",
    )
    line = c.execute("select id from pii.fee_bank_line").fetchone()["id"]
    aside = "insert into fee_bank_match (tenant_id, line_id, note, matched_by) values (%s, %s, 'a gift', 'a test')"
    c.execute(aside, (s["tenant"], line))
    with pytest.raises(psycopg.errors.UniqueViolation), c.transaction():
        c.execute(aside, (s["tenant"], line))
    assert "0 matched, 1 set aside" in tally.check_bank(c, s["tenant"])[1]
    # a page left open, or the machine, does not overrule the person who set it aside
    _refused(c, "set aside", psycopg.errors.UniqueViolation, s, line, paid)
    _match(c, s, line, paid, note="it had been set aside")
    assert "1 matched, 0 set aside" in tally.check_bank(c, s["tenant"])[1]


def test_a_deposit_whose_payment_was_reversed_takes_the_one_that_replaces_it(school):
    c, s = school
    f = s["family"]
    one = fee_rows.a_payment(c, s, f, 12500, PAID, "transfer", "UTRFIX1")
    two = fee_rows.a_payment(c, s, f, 7500, PAID, "transfer", "UTRFIX1")
    tally.load(c, "june.csv", fee_bank.statement((_day(PAID), "20,000.00", "Made up", "")), by="a test")
    line = c.execute("select id from pii.fee_bank_line").fetchone()["id"]
    _match(c, s, line, one, two)
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, note, recorded_by, reverses)"
        " select tenant_id, family_id, -amount, paid_on, route, reference, 'wrong family', 'a test', id from fee_payment where id = %s",
        (two,),
    )
    assert tally.check_bank(c, s["tenant"])[0] is False
    small = fee_rows.a_payment(c, s, f, 7000, PAID, "transfer", "UTRFIX1")
    again = fee_rows.a_payment(c, s, f, 7500, PAID, "transfer", "UTRFIX1")
    _refused(c, "add up to it", psycopg.errors.RaiseException, s, line, small)
    _match(c, s, line, again)
    ok, words = tally.check_bank(c, s["tenant"])
    assert ok
    assert "1 matched, 0 set aside, 0 open" in words
