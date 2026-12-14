"""A bank line that names a parent's claim records the payment by itself (ADR 0229): the bank's line and the parent's
claim must agree on the reference and the amount, and only then. Everything else waits for a person, as before.
Made up; rolled back."""

import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import tally
from tests import fee_bank, fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PAID = date(2027, 6, 10)
AUTO = "Bank line + parent claim (automatic)"


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        s["other"] = fee_rows.a_family(c, s)
        s["parent"] = a_parent(c, s, s["family"])
        s["other_parent"] = a_parent(c, s, s["other"])
        yield c, s
        c.rollback()


def a_parent(c, s, family):
    return c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], family),
    ).fetchone()["id"]


def claim(c, parent, amount, ref):
    return c.execute(
        "select pii.parent_claim_payment(%s, %s, %s, %s, gen_random_uuid()) as id",
        (parent, amount, PAID, ref),
    ).fetchone()["id"]


def state(c, claim_id):
    return c.execute(
        "select status, decided_by, fee_payment_id from pii.payment_claim where id = %s", (claim_id,)
    ).fetchone()


def _day(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def test_a_line_naming_the_claims_reference_and_amount_records_the_payment(school):
    c, s = school
    cl = claim(c, s["parent"], 40000, "435912345678")
    ref = (
        "CS-" + str(s["family"]).replace("-", "")[:6].upper()
    )  # the family's own reference (ADR 0227 item 2)
    text = fee_bank.statement(
        (_day(PAID), "40,000.00", f"UPI/435912345678/made up payer/School fees {ref}", "")
    )
    got = tally.load(c, "alert.csv", text, by="a test")
    assert got["accepted"] == 1
    row = state(c, cl)
    assert row["status"] == "accepted" and row["decided_by"] == AUTO
    pay = c.execute(
        "select family_id, amount, route, reference, recorded_by from fee_payment where id = %s",
        (row["fee_payment_id"],),
    ).fetchone()
    assert (str(pay["family_id"]), pay["amount"], pay["route"], pay["reference"], pay["recorded_by"]) == (
        str(s["family"]),
        40000,
        "transfer",
        "435912345678",
        AUTO,
    )
    match = c.execute("select payment_id, matched_by from fee_bank_match").fetchall()
    assert [(m["payment_id"], m["matched_by"]) for m in match] == [(row["fee_payment_id"], AUTO)]
    assert got["open"] == 0


def test_a_different_amount_or_a_reference_with_no_digit_waits_for_a_person(school):
    c, s = school
    short = claim(c, s["parent"], 40000, "UTRSHORT01")
    words = claim(c, s["other_parent"], 15000, "online banking")
    text = fee_bank.statement(
        (_day(PAID), "39,000.00", "IMPS UTRSHORT01", ""),  # the reference, not the amount
        (_day(PAID), "15,000.00", "NEFT online banking made up payer", ""),  # words name nothing
    )
    got = tally.load(c, "june.csv", text, by="a test")
    assert got["accepted"] == 0
    assert state(c, short)["status"] == "submitted"
    assert state(c, words)["status"] == "submitted"
    assert c.execute("select count(*) as n from fee_bank_match").fetchone()["n"] == 0


def test_two_claims_with_one_reference_or_a_utr_already_saved_wait_for_a_person(school):
    c, s = school
    a = claim(c, s["parent"], 20000, "UTRTWICE01")
    b = claim(c, s["other_parent"], 20000, "UTRTWICE01")
    saved = claim(c, s["parent"], 30000, "UTRSAVED01")
    by_hand = fee_rows.a_payment(c, s, s["family"], 30000, PAID, "transfer", "UTRSAVED01")
    text = fee_bank.statement(
        (_day(PAID), "20,000.00", "IMPS UTRTWICE01", ""),
        (_day(PAID), "30,000.00", "IMPS UTRSAVED01", ""),
    )
    got = tally.load(c, "june.csv", text, by="a test")
    assert got["accepted"] == 0
    assert {state(c, x)["status"] for x in (a, b, saved)} == {"submitted"}
    # the saved UTR still goes the old way: the line proposes the payment the office saved
    assert (
        c.execute(
            "select proposed_payment_id from pii.fee_bank_line where narration = 'IMPS UTRSAVED01'"
        ).fetchone()["proposed_payment_id"]
        == by_hand
    )


def test_loading_the_same_line_again_records_nothing_more(school):
    c, s = school
    claim(c, s["parent"], 40000, "435912345678")
    text = fee_bank.statement((_day(PAID), "40,000.00", "UPI/435912345678/made up payer", ""))
    assert tally.load(c, "alert.csv", text, by="a test")["accepted"] == 1
    again = tally.load(c, "alert-again.csv", text, by="a test")
    assert again["accepted"] == 0
    assert c.execute("select count(*) as n from fee_payment").fetchone()["n"] == 1


def test_the_reference_in_the_lines_reference_column_is_read_too(school):
    c, s = school
    cl = claim(c, s["other_parent"], 25000, "N26B0012345")
    text = fee_bank.statement((_day(PAID), "25,000.00", "NEFT made up payer", "n26b0012345"))
    assert tally.load(c, "june.csv", text, by="a test")["accepted"] == 1
    assert state(c, cl)["status"] == "accepted"
