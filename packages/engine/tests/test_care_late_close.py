"""A month's daycare and clubs may close on a day of their own, after the month has begun (config `care.late_close`; Nimish, 1 Jan
2027: January open until the 5th). Every person is made up; rolled back."""

import json
import os
from datetime import date, timedelta

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

WEEK = json.dumps([{"weekday": d, "starts_at": "13:00", "ends_at": "15:00"} for d in (1, 2, 3, 4, 5)])


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["today"] = c.execute("select internal.school_day(%s, now()) as d", (s["tenant"],)).fetchone()["d"]
        s["month"] = s["today"].replace(day=1)
        s["next"] = (s["month"] + timedelta(days=32)).replace(day=1)
        c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,"
            " late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, 'late close test', %s, %s, 0, 0, 0, 0, 0, 0, 0, 'copied')",
            (s["tenant"], s["month"] - timedelta(days=40), s["month"] + timedelta(days=300)),
        )
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(s["today"].year - 5, 1, 15))
        s["parent"] = c.execute(
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            (s["tenant"], s["family"]),
        ).fetchone()["id"]
        s["club"] = c.execute(
            "insert into club (tenant_id, campus_id, name, monthly_fee, min_age_months) values (%s, %s, 'Chess', 1800, 0)"
            " returning id",
            (s["tenant"], s["neev"]),
        ).fetchone()["id"]
        # the usual window, whatever today's date: next month's is open all this month
        c.execute(
            "update config set value = jsonb_set(value, '{closes_on_day}', '31') where tenant_id = %s and key = 'care.booking_window'",
            (s["tenant"],),
        )
        yield c, s
        c.rollback()


def late(c, s, closes):
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'care.late_close', %s::jsonb, 'a test')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"], json.dumps({f"{s['month']:%Y-%m}": closes.isoformat()} if closes else {})),
    )


def book(c, s, month):
    return c.execute(
        "select pii.parent_book_care(%s, %s, %s, %s, %s::jsonb) as id",
        (s["parent"], s["kid"], s["neev"], month, WEEK),
    ).fetchone()["id"]


def join(c, s, month):
    c.execute("select pii.parent_club(%s, %s, %s, %s, true)", (s["parent"], s["kid"], s["club"], month))


def window(c, s, month):
    return c.execute("select open, closes_on from pii.parent_care(%s, %s)", (s["parent"], month)).fetchone()


def club_month(c, s):
    return c.execute("select join_month, closes_on from pii.parent_clubs(%s)", (s["parent"],)).fetchone()


def refused(c, do, *args):
    with pytest.raises(psycopg.errors.RaiseException, match="closed"):
        with c.transaction():
            do(c, *args)


def test_a_month_kept_open_is_booked_until_the_end_of_its_own_last_day(school):
    c, s = school
    late(c, s, s["today"])
    assert window(c, s, s["month"]) == {"open": True, "closes_on": s["today"]}
    assert club_month(c, s) == {"join_month": s["month"], "closes_on": s["today"]}
    status = c.execute(
        "select open, closes_on from pii.parent_care_status(%s, %s)", (s["parent"], s["month"])
    ).fetchone()
    assert status == {"open": True, "closes_on": s["today"]}
    booked = book(c, s, s["month"])
    join(c, s, s["month"])
    # owed the day it is booked: never overdue at once, and no late fee for days before the booking
    line = c.execute(
        "select due_on from fee_charge where care_booking_id = %s and kind = 'service'", (booked,)
    ).fetchone()
    assert line["due_on"] == s["today"]
    fee = c.execute(
        "select care_late_fee_due(%s, %s, %s) as n", (s["tenant"], booked, s["month"] + timedelta(days=9))
    ).fetchone()
    assert fee["n"] == 0


def test_after_its_last_day_the_month_is_closed_to_parents(school):
    c, s = school
    late(c, s, s["today"] - timedelta(days=1))
    assert window(c, s, s["month"])["open"] is False
    assert club_month(c, s)["join_month"] == s["next"]
    refused(c, book, s, s["month"])
    refused(c, join, s, s["month"])


def test_every_other_month_keeps_the_usual_window(school):
    c, s = school
    late(c, s, None)
    usual = window(c, s, s["next"])
    refused(c, book, s, s["month"])
    late(c, s, s["today"])
    assert window(c, s, s["next"]) == usual == {"open": True, "closes_on": s["next"] - timedelta(days=1)}
    booked = book(c, s, s["next"])
    line = c.execute(
        "select due_on from fee_charge where care_booking_id = %s and kind = 'service'", (booked,)
    ).fetchone()
    assert line["due_on"] == s["next"] - timedelta(days=1)
