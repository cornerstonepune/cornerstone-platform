"""The daycare late fee (ADR 0174 item 1): the database computes it when the office presses; grace till the 3rd, then
`care.late_fee_per_day` a day to the 10th at most, never for days already charged or after the line was paid. Hidden:
money. Every person is made up; rolled back."""

import json
import os
from datetime import date

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

JAN = date(2027, 1, 1)
WEEK = json.dumps(
    [{"weekday": d, "starts_at": "13:00", "ends_at": "16:00"} for d in range(1, 6)]
)  # 3 h: Rs 6,000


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
                " rules) values (%s, 'late test', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
                (s["tenant"],),
            )
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2022, 8, 3))
        yield c, s
        c.rollback()


def book(c, s, slots=WEEK, kid=None):
    return c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true) as id",
        (s["tenant"], kid or s["kid"], s["neev"], JAN, slots),
    ).fetchone()["id"]


def press(c, s, booking, on):
    return c.execute(
        "select care_late_fee(%s, %s, %s, 'the office') as n", (s["tenant"], booking, on)
    ).fetchone()["n"]


def late_lines(c, s):
    return c.execute(
        "select amount, due_on, note, child_id from fee_charge where family_id = %s and kind = 'late_fee'"
        " order by created_at, amount",
        (s["family"],),
    ).fetchall()


def test_grace_till_the_3rd_then_a_day_each_to_the_10th_never_twice(school):
    c, s = school
    b = book(c, s)  # Rs 6,000 due 31 Dec 2026, unpaid
    assert press(c, s, b, date(2027, 1, 3)) == 0
    assert late_lines(c, s) == []
    assert press(c, s, b, date(2027, 1, 6)) == 300  # the 4th, 5th, 6th
    assert press(c, s, b, date(2027, 1, 6)) == 0
    assert press(c, s, b, date(2027, 1, 12)) == 400  # the 7th to the 10th
    assert press(c, s, b, date(2027, 1, 20)) == 0
    got = late_lines(c, s)
    assert [r["amount"] for r in got] == [300, 400]
    assert got[0]["due_on"] == date(2027, 1, 6) and got[0]["child_id"] == s["kid"]
    assert "3 days" in got[0]["note"] and "4 days" in got[1]["note"]


def test_a_line_paid_in_time_takes_none_and_a_late_payment_stops_the_days(school):
    c, s = school
    b = book(c, s)
    fee_rows.a_payment(c, s, s["family"], 6000, date(2026, 12, 30))
    assert press(c, s, b, date(2027, 1, 8)) == 0
    other = fee_rows.a_family(c, s)
    kid = fee_rows.a_child(c, s, other, "N", birthday=date(2022, 8, 3))
    b2 = book(c, s, kid=kid)
    fee_rows.a_payment(c, s, other, 6000, date(2027, 1, 6))
    assert press(c, s, b2, date(2027, 1, 9)) == 200  # the 4th and 5th: paid on the 6th


def test_the_rate_is_the_config_row(school):
    c, s = school
    c.execute(
        "update config set value = '150' where tenant_id = %s and key = 'care.late_fee_per_day'",
        (s["tenant"],),
    )
    b = book(c, s)
    assert press(c, s, b, date(2027, 1, 6)) == 450


def test_a_mid_month_start_and_an_old_version_take_no_late_fee(school):
    c, s = school
    mid = book(c, s, json.dumps([{**x, "from_on": "2027-01-12"} for x in json.loads(WEEK)]))
    assert press(c, s, mid, date(2027, 1, 20)) == 0
    kid = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2022, 8, 3))
    old = book(c, s, kid=kid)
    book(c, s, json.dumps([{"weekday": 1, "starts_at": "13:00", "ends_at": "14:00"}]), kid=kid)
    with pytest.raises(psycopg.errors.RaiseException):
        with c.transaction():
            press(c, s, old, date(2027, 1, 8))
    assert [r["amount"] for r in late_lines(c, s)] == []
