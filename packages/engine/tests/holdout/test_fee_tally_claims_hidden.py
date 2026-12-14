"""Hidden (ADR 0229): money recorded with no person's click must be exactly the bank's and the parent's, once."""

import os
from datetime import date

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
        s["parent"] = c.execute(
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Father') returning id",
            (s["tenant"], s["family"]),
        ).fetchone()["id"]
        yield c, s
        c.rollback()


def claim(c, parent, amount, ref):
    return c.execute(
        "select pii.parent_claim_payment(%s, %s, %s, %s, gen_random_uuid()) as id",
        (parent, amount, PAID, ref),
    ).fetchone()["id"]


def status(c, claim_id):
    return c.execute("select status from pii.payment_claim where id = %s", (claim_id,)).fetchone()["status"]


def test_a_reference_inside_a_longer_number_names_no_claim(school):
    c, s = school
    cl = claim(c, s["parent"], 5000, "4359123")
    text = fee_bank.statement((PAID.strftime("%d/%m/%Y"), "5,000.00", "UPI/43591234/made up payer", ""))
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 0
    assert status(c, cl) == "submitted"


def test_two_lines_naming_one_claim_accept_neither(school):
    c, s = school
    cl = claim(c, s["parent"], 5000, "UTRDOUBLE1")
    day = PAID.strftime("%d/%m/%Y")
    text = fee_bank.statement(
        (day, "5,000.00", "IMPS UTRDOUBLE1 a", ""), (day, "5,000.00", "IMPS UTRDOUBLE1 b", "")
    )
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 0
    assert status(c, cl) == "submitted"


def test_a_decided_claim_is_never_decided_again(school):
    c, s = school
    rejected = claim(c, s["parent"], 5000, "UTRREJECT1")
    c.execute(
        "select payment_claim_decide(%s, %s, false, null, 'Not in the bank yet', 'the office')",
        (s["tenant"], rejected),
    )
    text = fee_bank.statement((PAID.strftime("%d/%m/%Y"), "5,000.00", "IMPS UTRREJECT1", ""))
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 0
    assert status(c, rejected) == "rejected"
    assert c.execute("select count(*) as n from fee_payment").fetchone()["n"] == 0


def test_the_automatic_payment_is_on_the_familys_account_with_a_receipt_when_receipts_are_on(school):
    c, s = school
    cl = claim(c, s["parent"], 12345, "UTRRECEIP1")
    text = fee_bank.statement((PAID.strftime("%d/%m/%Y"), "12,345.00", "NEFT UTRRECEIP1", ""))
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 1
    pay = c.execute(
        "select p.family_id, p.amount from fee_payment p join pii.payment_claim cl on cl.fee_payment_id = p.id"
        " where cl.id = %s",
        (cl,),
    ).fetchone()
    assert str(pay["family_id"]) == str(s["family"]) and pay["amount"] == 12345


def test_a_line_naming_another_familys_reference_records_nothing(school):
    c, s = school
    cl = claim(c, s["parent"], 7000, "UTROTHER01")
    text = fee_bank.statement(
        (PAID.strftime("%d/%m/%Y"), "7,000.00", "UPI/UTROTHER01/made up payer/School fees CS-FFFFFF", "")
    )
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 0
    assert status(c, cl) == "submitted"


def test_a_line_naming_the_claims_own_family_reference_records_it(school):
    c, s = school
    cl = claim(c, s["parent"], 7000, "UTROWNFAM1")
    ref = "CS-" + str(s["family"]).replace("-", "")[:6].upper()
    text = fee_bank.statement(
        (PAID.strftime("%d/%m/%Y"), "7,000.00", f"UPI/UTROWNFAM1/made up payer/School fees {ref.lower()}", "")
    )
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 1
    assert status(c, cl) == "accepted"
