"""The tally reads references (ADR 0226 item 7): a bank line that names a standing payment's reference proposes that
payment first, even where the amount-and-date rule alone could not choose. A person still confirms. Made up; rolled back."""

import os
from datetime import date, timedelta
from decimal import Decimal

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
        s["other"] = fee_rows.a_family(c, s)
        s["days"] = c.execute("select match_days from fee_plan where id = %s", (s["plan"],)).fetchone()[
            "match_days"
        ]
        yield c, s
        c.rollback()


def _day(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def proposed(c):
    return {
        r["narration"]: r["proposed_payment_id"]
        for r in c.execute("select narration, proposed_payment_id from pii.fee_bank_line").fetchall()
    }


def test_a_line_that_names_a_payments_reference_proposes_that_payment(school):
    c, s = school
    a = fee_rows.a_payment(c, s, s["family"], 40000, PAID, "transfer", "435912345678")
    b = fee_rows.a_payment(c, s, s["other"], 40000, PAID, "transfer", "n26b0012345")
    text = fee_bank.statement(
        # two payments of 40,000 on the day: the amount rule alone leaves both lines open
        (_day(PAID), "40,000.00", "UPI/435912345678/made up payer/School fees CS-1A2B3C", ""),
        (
            _day(PAID),
            "40,000.00",
            "NEFT made up payer",
            "N26B0012345",
        ),  # in the reference column, another case
    )
    got = tally.load(c, "june.csv", text, by="a test")
    assert got["proposed"] == 2
    assert proposed(c) == {
        "UPI/435912345678/made up payer/School fees CS-1A2B3C": a,
        "NEFT made up payer": b,
    }
    assert c.execute("select count(*) as n from fee_bank_match").fetchone()["n"] == 0  # a person confirms


def test_a_reference_proposes_beyond_the_days_but_never_a_different_amount(school):
    c, s = school
    late = fee_rows.a_payment(c, s, s["family"], 52500, PAID, "transfer", "UTRLATE001")
    fee_rows.a_payment(c, s, s["family"], 9000, PAID, "transfer", "UTRWRONG01")
    text = fee_bank.statement(
        (_day(PAID + timedelta(days=s["days"] + 5)), "52,500.00", "IMPS UTRLATE001", ""),
        (
            _day(PAID),
            "9,500.00",
            "IMPS UTRWRONG01",
            "",
        ),  # the reference, but not the amount: left for a person
    )
    tally.load(c, "june.csv", text, by="a test")
    assert proposed(c) == {"IMPS UTRLATE001": late, "IMPS UTRWRONG01": None}


def test_a_short_reference_or_one_on_two_payments_proposes_nothing_by_itself(school):
    c, s = school
    fee_rows.a_payment(
        c, s, s["family"], 700, PAID, "transfer", "12345"
    )  # five characters: could sit in any narration
    fee_rows.a_payment(c, s, s["other"], 700, PAID, "transfer", "ref")
    fee_rows.a_payment(c, s, s["family"], 800, PAID, "transfer", "SAMEUTR999")
    fee_rows.a_payment(
        c, s, s["other"], 800, PAID, "transfer", "sameutr999"
    )  # one transfer saved on two families
    text = fee_bank.statement(
        (_day(PAID), "700.00", "UPI 12345 preference", ""),
        (_day(PAID), "800.00", "UPI SAMEUTR999", ""),
    )
    tally.load(c, "june.csv", text, by="a test")
    assert proposed(c) == {"UPI 12345 preference": None, "UPI SAMEUTR999": None}


def test_a_reversed_payment_is_not_proposed_by_its_reference(school):
    c, s = school
    gone = fee_rows.a_payment(c, s, s["family"], 6000, PAID, "transfer", "UTRGONE0001")
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, note, recorded_by, reverses)"
        " select tenant_id, family_id, -amount, paid_on, route, reference, 'a test reverses it', 'a test', id"
        " from fee_payment where id = %s",
        (gone,),
    )
    tally.load(
        c, "june.csv", fee_bank.statement((_day(PAID), "6,000.00", "UPI UTRGONE0001", "")), by="a test"
    )
    assert proposed(c) == {"UPI UTRGONE0001": None}
    assert (
        Decimal(
            c.execute(
                "select sum(amount) as t from fee_payment where family_id = %s", (s["family"],)
            ).fetchone()["t"]
        )
        == 0
    )


def test_a_line_naming_the_reference_wins_over_an_earlier_line_of_the_same_amount(school):
    c, s = school
    p = fee_rows.a_payment(c, s, s["family"], 25000, PAID, "transfer", "UTRFIRST0042")
    text = fee_bank.statement(
        (
            _day(PAID - timedelta(days=1)),
            "25,000.00",
            "NEFT a made up payer",
            "",
        ),  # earlier, same amount, no reference
        (_day(PAID), "25,000.00", "UPI/UTRFIRST0042/made up", ""),
    )
    tally.load(c, "june.csv", text, by="a test")
    assert proposed(c) == {"NEFT a made up payer": None, "UPI/UTRFIRST0042/made up": p}


def test_a_reference_inside_a_longer_number_or_with_no_digit_names_nothing(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 3000, PAID - timedelta(days=60), "cheque", "123456")
    fee_rows.a_payment(c, s, s["other"], 4100, PAID - timedelta(days=60), "transfer", "Online fees")
    text = fee_bank.statement(
        (
            _day(PAID),
            "3,000.00",
            "UPI/991234567890/made up",
            "",
        ),  # the cheque number sits inside a longer UTR
        (_day(PAID), "4,100.00", "UPI made up payer online fees", ""),
    )
    tally.load(c, "june.csv", text, by="a test")
    assert proposed(c) == {"UPI/991234567890/made up": None, "UPI made up payer online fees": None}
