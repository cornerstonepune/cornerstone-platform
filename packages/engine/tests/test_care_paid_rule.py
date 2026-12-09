"""Paid means one thing on the desk and in the late fee (ADR 0174 item 5): both read `fee_due_steps`, payments by their
dates. Every person is made up; rolled back."""

import json
import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import care
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

JAN = date(2027, 1, 1)
WEEK = json.dumps([{"weekday": d, "starts_at": "13:00", "ends_at": "16:00"} for d in range(1, 6)])


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        if not c.execute(
            "select 1 from fee_plan where tenant_id = %s and %s between starts_on and ends_on",
            (s["tenant"], JAN),
        ).fetchone():
            c.execute(
                "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent,"
                " pay_in_full_percent, benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days,"
                " rules) values (%s, 'paid rule', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
                (s["tenant"],),
            )
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2022, 8, 3))
        yield c, s
        c.rollback()


def row(c, s, today):
    (r,) = [x for x in care.month(c, s["tenant"], JAN, today)["rows"] if x["child_id"] == str(s["kid"])]
    return r


def book(c, s, slots=WEEK):
    return c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true) as id",
        (s["tenant"], s["kid"], s["neev"], JAN, slots),
    ).fetchone()["id"]


def test_a_line_paid_on_the_7th_reads_paid_and_still_owes_three_days(school):
    c, s = school
    book(c, s)  # Rs 6,000 due 31 Dec 2026
    fee_rows.a_payment(c, s, s["family"], 6000, date(2027, 1, 7))
    r = row(c, s, date(2027, 1, 9))
    assert r["payment"] == "Paid"
    assert r["late_fee"] == 300  # the 4th, 5th and 6th it was unpaid
    assert not r["not_enlisted"]


def test_a_line_unpaid_on_the_day_is_not_enlisted_after_the_10th(school):
    c, s = school
    book(c, s)
    r = row(c, s, date(2027, 1, 12))
    assert r["payment"] == "Not paid" and r["late_fee"] == 700 and r["not_enlisted"]
    assert row(c, s, date(2027, 1, 8))["not_enlisted"] is False  # not yet past the 10th


def test_a_mid_month_start_is_never_not_enlisted(school):
    c, s = school
    book(c, s, json.dumps([{**x, "from_on": "2027-01-12"} for x in json.loads(WEEK)]))
    r = row(c, s, date(2027, 1, 20))
    assert r["payment"] == "Not paid" and r["late_fee"] == 0
    assert r["not_enlisted"] is False
