"""ADR 0282: the January the office loaded goes back to waiting for the parent. The bookings and club places stop counting, their
charges are reversed, the week is kept for the parent to confirm. Every person is made up; rolled back."""

import json
import os
from datetime import date
from pathlib import Path

import psycopg
import pytest

from engine.core import db
from engine.fees import care
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

MIGRATION = Path(__file__).parents[3] / "supabase/migrations/20270531090000_care_waits_for_the_parent.sql"
JAN, FEB = date(2027, 1, 1), date(2027, 2, 1)
WEEK = [{"weekday": d, "starts_at": "13:00", "ends_at": "16:00"} for d in (1, 2, 3, 4, 5)]


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,"
            " late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, 'waits test', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
            (s["tenant"],),
        )
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2022, 8, 3))
        s["own"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 8, 3))
        s["club"] = c.execute(
            "insert into club (tenant_id, campus_id, name, monthly_fee, min_age_months) values (%s, %s, 'Chess', 1800, 0)"
            " returning id",
            (s["tenant"], s["neev"]),
        ).fetchone()["id"]
        yield c, s
        c.rollback()


def book(c, s, kid, week=WEEK):
    return c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'the desk', true) as id",
        (s["tenant"], kid, s["neev"], JAN, json.dumps(week)),
    ).fetchone()["id"]


def standing(c, kid):
    return c.execute(
        "select k.status, k.fee, (select count(*) from care_booking_slot x where x.booking_id = k.id) as days from care_booking k"
        " where k.child_id = %s and k.month = %s and not exists (select 1 from care_booking n where n.supersedes = k.id)",
        (kid, JAN),
    ).fetchone()


def owed(c, kid):
    return c.execute(
        "select coalesce(sum(amount), 0) as n from fee_charge where child_id = %s and service_month = %s",
        (kid, JAN),
    ).fetchone()["n"]


def join(c, s, kid):
    c.execute(
        "select club_place_set(%s, %s, %s, %s, true, 'the desk', true)", (s["tenant"], kid, s["club"], JAN)
    )


def test_what_the_office_loaded_waits_and_owes_nothing_until_someone_books(school):
    c, s = school
    book(c, s, s["kid"])
    join(c, s, s["kid"])
    assert owed(c, s["kid"]) == 6000 + 1800

    c.execute(MIGRATION.read_text())
    c.execute(MIGRATION.read_text())  # twice changes nothing more

    assert standing(c, s["kid"]) == {"status": "proposed", "fee": None, "days": 5}
    assert owed(c, s["kid"]) == 0
    assert care.month(c, s["tenant"], JAN)["rows"] == []
    assert care.check_charged(c, s["tenant"])[0]
    # the monthly club run charges no place that is waiting
    assert (
        c.execute("select club_charge(%s, %s, null, 'the run') as n", (s["tenant"], JAN)).fetchone()["n"] == 0
    )

    # the yes: a booking with its fee, and a second run of the migration leaves it standing
    book(c, s, s["kid"])
    join(c, s, s["kid"])
    c.execute(MIGRATION.read_text())
    assert standing(c, s["kid"])["status"] == "booked"
    assert owed(c, s["kid"]) == 6000 + 1800


def test_a_parents_own_january_stands_even_after_the_move_to_neev(school):
    c, s = school
    c.execute(
        "insert into care_booking (tenant_id, child_id, campus_id, month, version, status, by_office, recorded_by)"
        " values (%s, %s, %s, %s, 1, 'cancelled', false, 'parent x')",
        (s["tenant"], s["own"], s["neev"], JAN),
    )
    book(c, s, s["own"])  # written again as the office, as the move does
    c.execute(MIGRATION.read_text())
    assert standing(c, s["own"])["status"] == "booked" and owed(c, s["own"]) > 0


def test_a_waiting_week_can_be_declined_and_never_holds_a_fee(school):
    c, s = school
    book(c, s, s["kid"])
    c.execute(MIGRATION.read_text())
    book(c, s, s["kid"], week=[])
    assert standing(c, s["kid"])["status"] == "cancelled" and owed(c, s["kid"]) == 0
    with pytest.raises(psycopg.errors.CheckViolation), c.transaction():
        c.execute(
            "insert into care_booking (tenant_id, child_id, campus_id, month, version, status, hours_a_day, care_rate_id, rate, fee,"
            " by_office, recorded_by) select tenant_id, %s, campus_id, %s, 1, 'proposed', hours_a_day, care_rate_id, rate, fee, true, 'x'"
            " from care_booking where child_id = %s and status = 'booked' limit 1",
            (s["own"], FEB, s["kid"]),
        )


def test_no_reply_books_nothing(school):
    c, _ = school
    assert c.execute("select to_regprocedure('care_carry(uuid,date,text)') as f").fetchone()["f"] is None
