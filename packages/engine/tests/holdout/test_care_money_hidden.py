"""Daycare bookings and payment claims (ADRs 0157, 0159, 0173): the money rules the database holds, so the parent's page, the
office's desk and the engine all go through the same three doors (care_book, pii.parent_claim_payment,
payment_claim_decide). Hidden: money, privacy and the database's own refusals. Every person is made up; rolled back."""

import json
import os
from datetime import date
from decimal import Decimal

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

JAN = date(2027, 1, 1)
FEB = date(2027, 2, 1)


def week(*days):
    """Slots as the page sends them: (weekday 1-5, start, end), each a whole month."""
    return json.dumps([{"weekday": d, "starts_at": a, "ends_at": b} for d, a, b in days])


# Riya's January (the drawing): Mon, Wed, Fri 1:30-5:30; Tue, Thu 1:30-3:00 and 4:00-5:30 around Taekwondo = 18 h a week
RIYA = week(
    (1, "13:30", "17:30"),
    (2, "13:30", "15:00"),
    (2, "16:00", "17:30"),
    (3, "13:30", "17:30"),
    (4, "13:30", "15:00"),
    (4, "16:00", "17:30"),
    (5, "13:30", "17:30"),
)
# Kabir's: Mon-Fri 9:30-6:00 = 8.5 h a day
KABIR = week(*[(d, "09:30", "18:00") for d in range(1, 6)])


def hours_a_day(h):
    return week(*[(d, "09:00", f"{9 + h:02d}:00") for d in range(1, 6)])


def next_month():
    today = date.today()
    return date(today.year + (today.month == 12), today.month % 12 + 1, 1)


def a_kid(c, s, family, birthday, *, school_place=True):
    """A made-up child in `family`; with no school place (no year_programme) when `school_place` is False. A daycare-only
    child has no band: a place, not a grade (ADR 0159 item 7)."""
    if school_place:
        return fee_rows.a_child(c, s, family, "N", birthday=birthday)
    kid = c.execute(
        "insert into child (tenant_id, band, active) values (%s, null, true) returning id", (s["tenant"],)
    ).fetchone()["id"]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name, birthday) values (%s, %s, 'Made', 'Up', %s)",
        (s["tenant"], kid, birthday),
    )
    c.execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)",
        (kid, s["tenant"], family),
    )
    return kid


def a_parent(c, s, family):
    return c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], family),
    ).fetchone()["id"]


def book(c, s, kid, month, slots, *, office=True):
    return c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', %s) as id",
        (s["tenant"], kid, s["neev"], month, slots, office),
    ).fetchone()["id"]


def parent_book(c, s, parent, kid, month, slots):
    return c.execute(
        "select pii.parent_book_care(%s, %s, %s, %s, %s::jsonb) as id", (parent, kid, s["neev"], month, slots)
    ).fetchone()["id"]


def balance(c, family):
    return c.execute("select balance from fee_account where family_id = %s", (family,)).fetchone()["balance"]


def care_lines(c, kid):
    return [
        (r["kind"], r["amount"])
        for r in c.execute(
            "select c.kind, c.amount from fee_charge c join care_booking k on k.id = c.care_booking_id"
            " where c.child_id = %s order by k.month, k.version, c.kind = 'reversal'",
            (kid,),
        ).fetchall()
    ]


def claim(c, parent, amount=7200, ref="435912887104"):
    return c.execute(
        "select pii.parent_claim_payment(%s, %s, date '2026-12-20', %s, gen_random_uuid()) as id",
        (parent, amount, ref),
    ).fetchone()["id"]


def decide(c, s, claim_id, accept, *, amount=None, reason=None):
    return c.execute(
        "select payment_claim_decide(%s, %s, %s, %s, %s, 'the office') as id",
        (s["tenant"], claim_id, accept, amount, reason),
    ).fetchone()["id"]


@pytest.fixture
def school(monkeypatch):
    """A school of its own, with a fee plan covering January 2027 and next month (a service line sits in the plan of
    the school year that covers its month: ADR 0157 as built by 20270301110000)."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        for m in (JAN, date.today().replace(day=1), next_month()):
            if not c.execute(
                "select 1 from fee_plan where tenant_id = %s and %s between starts_on and ends_on",
                (s["tenant"], m),
            ).fetchone():
                c.execute(
                    "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent,"
                    " pay_in_full_percent, benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days,"
                    " rules) values (%s, %s, %s, %s + interval '1 year' - interval '1 day', 0, 0, 0, 0, 0, 0, 0, 'copied')",
                    (s["tenant"], f"care test {m}", m, m),
                )
        s["family"] = fee_rows.a_family(c, s)
        s["parent"] = a_parent(c, s, s["family"])
        yield c, s
        c.rollback()


def test_a_months_fee_is_the_weeks_hours_over_five_times_the_rate_for_the_childs_age(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))  # over 3 on 1 Jan 2027: Rs 2,000 a month per daily hour
    kabir = a_kid(c, s, s["family"], date(2025, 1, 15))  # 1 year 11 months: Rs 2,200
    baby = a_kid(c, s, s["family"], date(2026, 3, 2))  # under 1.5 years: Rs 3,000
    got = {}
    for kid, slots in ((riya, RIYA), (kabir, KABIR), (baby, hours_a_day(1))):
        b = book(c, s, kid, JAN, slots)
        got[kid] = c.execute(
            "select status, version, hours_a_day, rate, fee from care_booking where id = %s", (b,)
        ).fetchone()
    assert got[riya] == {
        "status": "booked",
        "version": 1,
        "hours_a_day": Decimal("3.6"),
        "rate": 2000,
        "fee": 7200,
    }
    assert got[kabir] == {
        "status": "booked",
        "version": 1,
        "hours_a_day": Decimal("8.5"),
        "rate": 2200,
        "fee": 18700,
    }
    assert got[baby] == {"status": "booked", "version": 1, "hours_a_day": 1, "rate": 3000, "fee": 3000}
    line = c.execute(
        "select kind, service, amount, due_on, service_month from fee_charge where child_id = %s", (riya,)
    ).fetchone()
    # due on the last day of the month before (ADR 0173 item 3: pay between the 25th and the month's end)
    assert line == {
        "kind": "service",
        "service": "daycare",
        "amount": 7200,
        "due_on": date(2026, 12, 31),
        "service_month": JAN,
    }
    assert balance(c, s["family"]) == 7200 + 18700 + 3000


def test_a_rate_is_a_row_from_a_date_and_never_rewrites_an_earlier_month(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    book(c, s, riya, JAN, RIYA)
    c.execute(
        "insert into care_rate (tenant_id, from_months, to_months, rupees_per_daily_hour, effective_from, recorded_by)"
        " values (%s, 36, null, 2100, %s, 'a test')",
        (s["tenant"], FEB),
    )
    book(c, s, riya, FEB, RIYA)
    fees = c.execute(
        "select month, fee from care_booking where child_id = %s order by month", (riya,)
    ).fetchall()
    assert [(r["month"], r["fee"]) for r in fees] == [(JAN, 7200), (FEB, 7560)]


def starting(slots, on):
    """The same week, starting part-way through the month on `on` (to the month's end)."""
    return json.dumps([{**x, "from_on": on.isoformat()} for x in json.loads(slots)])


def fee_of(c, booking):
    return c.execute("select fee from care_booking where id = %s", (booking,)).fetchone()["fee"]


def test_a_mid_month_start_pays_the_10_day_slabs_left(school):
    # ADR 0173 item 1 (the Daycare Policy, Nimish 8 Dec 2026): slabs 1-10, 11-20, 21-end; the start date's slab counts.
    c, s = school
    kids = [a_kid(c, s, s["family"], date(2022, 8, 3)) for _ in range(6)]  # over 3: Riya's week is Rs 7,200
    starts = [
        JAN,
        date(2027, 1, 10),
        date(2027, 1, 11),
        date(2027, 1, 12),
        date(2027, 1, 21),
        date(2027, 1, 31),
    ]
    made = [book(c, s, k, JAN, starting(RIYA, on)) for k, on in zip(kids, starts, strict=True)]
    assert [fee_of(c, b) for b in made] == [7200, 7200, 4800, 4800, 2400, 2400]
    assert care_lines(c, kids[3]) == [("service", 4800)]
    # the start date is kept on the version's slots, and a line that starts part-way is due on its start date
    assert {
        r["from_on"]
        for r in c.execute("select from_on from care_booking_slot where booking_id = %s", (made[3],))
    } == {date(2027, 1, 12)}
    due = c.execute("select due_on from fee_charge where care_booking_id = %s", (made[3],)).fetchone()[
        "due_on"
    ]
    assert due == date(2027, 1, 12)


def test_slabs_are_rounded_to_the_rupee_once(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    # 15 minutes a week = 0.05 h a day: 0.05 x 2,000 = Rs 100 a month; two slabs = 66.67 -> Rs 67 (per slab: 33 + 33 = 66)
    b = book(c, s, riya, FEB, starting(week((1, "09:00", "09:15")), date(2027, 2, 14)))
    assert fee_of(c, b) == 67


def test_a_change_from_a_date_keeps_the_old_week_for_the_slabs_before_it(school):
    # ADR 0173 item 1: "if the change is from the 22nd, then the applicable fee will be for 20-30th"
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    first = book(c, s, riya, JAN, RIYA)  # Rs 7,200
    # from the 22nd: Mon-Fri 9:30-6:00 = 8.5 h x 2,000 = Rs 17,000 a month; 7,200 x 2/3 + 17,000 / 3 = 10,466.67
    second = book(c, s, riya, JAN, starting(KABIR, date(2027, 1, 22)))
    assert fee_of(c, second) == 10467
    assert care_lines(c, riya) == [("service", 7200), ("reversal", -7200), ("service", 10467)]
    due = c.execute(
        "select due_on from fee_charge where care_booking_id = %s and kind = 'service'", (second,)
    ).fetchone()["due_on"]
    # money for the earlier slabs was already due on 31 Dec: a change never moves it later (least of the two)
    assert due == date(2026, 12, 31)
    # a third change from the 5th: the first slab counts too, so the whole month is the new week
    third = book(c, s, riya, JAN, starting(RIYA, date(2027, 1, 5)))
    assert fee_of(c, third) == 7200
    # a change in slab 3 after one in slab 2 keeps slab 1 of the first week and slab 2 of the second
    kid = a_kid(c, s, s["family"], date(2022, 8, 3))
    book(c, s, kid, JAN, RIYA)  # 2,400 a slab
    book(c, s, kid, JAN, starting(KABIR, date(2027, 1, 15)))  # 17,000 / 3 a slab from slab 2
    last = book(c, s, kid, JAN, starting(hours_a_day(1), date(2027, 1, 25)))  # 2,000 / 3 for slab 3
    assert fee_of(c, last) == round(2400 + 17000 / 3 + 2000 / 3)
    assert first != second


def test_a_full_day_every_weekday_is_5_percent_less_and_nothing_else_is(school):
    # ADR 0173 item 2: 9 am to 6 pm every weekday -> 5% off (the percent is a config row)
    c, s = school
    kids = [a_kid(c, s, s["family"], date(2022, 8, 3)) for _ in range(3)]
    full = book(c, s, kids[0], JAN, hours_a_day(9))  # 9 x 2,000 = 18,000, less 5% = 17,100
    almost = book(
        c, s, kids[1], JAN, week(*[(d, "09:00", "18:00") for d in range(1, 5)], (5, "09:00", "17:45"))
    )
    split = book(
        c,
        s,
        kids[2],
        JAN,
        week(*[(d, "09:00", "18:00") for d in range(1, 5)], (5, "09:00", "13:00"), (5, "13:00", "18:00")),
    )
    assert fee_of(c, full) == 17100
    assert fee_of(c, almost) == round((36 + 8.75) / 5 * 2000)
    assert fee_of(c, split) == 18000
    row = c.execute(
        "select value from config where tenant_id = %s and key = 'care.full_day_discount'", (s["tenant"],)
    ).fetchone()
    assert row is not None and Decimal(str(row["value"]["percent"])) == 5


def test_no_reply_carries_last_months_week_forward_once(school):
    # ADR 0173 item 4: "If there is no confirmation, previous month's hours will be carried forward."
    c, s = school
    quiet, joined, replied, cancelled = (a_kid(c, s, s["family"], date(2022, 8, 3)) for _ in range(4))
    book(c, s, quiet, JAN, RIYA)
    book(c, s, joined, JAN, starting(RIYA, date(2027, 1, 12)))  # a mid-month join carries as a whole month
    book(c, s, replied, JAN, RIYA)
    book(c, s, replied, FEB, hours_a_day(1))
    book(c, s, cancelled, JAN, RIYA)
    book(c, s, cancelled, FEB, RIYA)
    book(c, s, cancelled, FEB, "[]")
    carried = c.execute("select care_carry(%s, %s, 'carry test') as n", (s["tenant"], FEB)).fetchone()["n"]
    assert carried == 2
    feb = {
        r["child_id"]: r
        for r in c.execute(
            "select child_id, status, fee, by_office, recorded_by from care_booking k where month = %s"
            " and not exists (select 1 from care_booking n where n.supersedes = k.id)",
            (FEB,),
        )
    }
    assert feb[quiet]["status"] == "booked" and feb[quiet]["fee"] == 7200 and feb[quiet]["by_office"]
    assert feb[quiet]["recorded_by"] == "carry test"
    assert feb[joined]["fee"] == 7200
    assert feb[replied]["fee"] == 2000
    assert feb[cancelled]["status"] == "cancelled"
    weeks = {
        (r["weekday"], r["starts_at"].isoformat(timespec="minutes"), r["from_on"])
        for r in c.execute(
            "select x.weekday, x.starts_at, x.from_on from care_booking_slot x join care_booking k on k.id = x.booking_id"
            " where k.child_id = %s and k.month = %s",
            (joined, FEB),
        )
    }
    assert {w[2] for w in weeks} == {FEB} and (1, "13:30", FEB) in weeks
    again = c.execute("select care_carry(%s, %s, 'carry test') as n", (s["tenant"], FEB)).fetchone()["n"]
    assert again == 0


def test_a_start_date_outside_the_month_or_different_slot_starts_are_refused(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    two_starts = json.dumps(
        [
            {"weekday": 1, "starts_at": "09:00", "ends_at": "10:00", "from_on": "2027-01-10"},
            {"weekday": 2, "starts_at": "09:00", "ends_at": "10:00", "from_on": "2027-01-12"},
        ]
    )
    for slots in (starting(RIYA, date(2027, 2, 3)), starting(RIYA, date(2026, 12, 20)), two_starts):
        with pytest.raises(psycopg.errors.RaiseException):
            with c.transaction():
                book(c, s, riya, JAN, slots)
    assert care_lines(c, riya) == []


@pytest.mark.parametrize(
    ("birthday", "jan", "feb"),
    [
        (date(2025, 7, 1), 3000, 2200),  # exactly 18 months on 1 Jan: still under 1.5 in January
        (date(2025, 7, 10), 3000, 2200),  # 18 months on 10 Jan: the new rate from February
        (date(2024, 1, 1), 2200, 2000),  # exactly 36 months on 1 Jan: still 1.5-3 in January
        (date(2024, 1, 10), 2200, 2000),  # 36 months on 10 Jan
    ],
)
def test_a_new_age_rate_applies_from_the_month_after_the_birthday_month(school, birthday, jan, feb):
    # Nimish, 7 Dec 2026 (ADR 0159 item 11): the age is read on the day before the 1st of the month
    c, s = school
    kid = a_kid(c, s, s["family"], birthday)
    rates = [
        c.execute(
            "select rate from care_booking where id = %s", (book(c, s, kid, m, hours_a_day(1)),)
        ).fetchone()["rate"]
        for m in (JAN, FEB)
    ]
    assert rates == [jan, feb]


def test_a_club_session_is_never_counted_as_daycare(school):
    # Nimish, 7 Dec 2026 (ADR 0159 item 13): daycare hours are the booked slots only; the parent books around the club
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    club = c.execute(
        "insert into club (tenant_id, campus_id, name, monthly_fee) values (%s, %s, 'Taekwondo (test)', 1500)"
        " returning id",
        (s["tenant"], s["neev"]),
    ).fetchone()["id"]
    for d in (2, 4):
        c.execute(
            "insert into club_session (club_id, tenant_id, weekday, starts_at, ends_at) values (%s, %s, %s, '15:00', '16:00')",
            (club, s["tenant"], d),
        )
    c.execute(
        "insert into club_place (tenant_id, club_id, child_id, from_month, joined_by) values (%s, %s, %s, %s, 'a test')",
        (s["tenant"], club, riya, JAN),
    )
    b = book(c, s, riya, JAN, RIYA)
    assert c.execute("select hours_a_day, fee from care_booking where id = %s", (b,)).fetchone() == {
        "hours_a_day": Decimal("3.6"),
        "fee": 7200,
    }


def test_a_change_before_the_window_closes_reverses_the_old_charge_and_charges_the_new(school):
    c, s = school
    # the window for next month is open all of this month: it closes on the 31st, or the month's last day
    c.execute(
        "update config set value = jsonb_set(value, '{closes_on_day}', '31') where tenant_id = %s"
        " and key = 'care.booking_window'",
        (s["tenant"],),
    )
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    first = parent_book(c, s, s["parent"], riya, next_month(), hours_a_day(1))
    second = parent_book(c, s, s["parent"], riya, next_month(), hours_a_day(2))
    assert care_lines(c, riya) == [("service", 2000), ("reversal", -2000), ("service", 4000)]
    v2 = c.execute("select version, supersedes from care_booking where id = %s", (second,)).fetchone()
    assert v2 == {"version": 2, "supersedes": first}
    assert balance(c, s["family"]) == 4000
    # cancelling is one more version: the charge is reversed and nothing is charged
    parent_book(c, s, s["parent"], riya, next_month(), "[]")
    assert care_lines(c, riya)[-1] == ("reversal", -4000)
    assert balance(c, s["family"]) == 0


def test_after_the_window_closes_only_the_office_changes_a_booking(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    this_month = date.today().replace(day=1)  # its window closed on the 25th of last month at the latest
    with pytest.raises(psycopg.errors.RaiseException, match="closed"):
        with c.transaction():
            parent_book(c, s, s["parent"], riya, this_month, hours_a_day(1))
    assert care_lines(c, riya) == []
    book(c, s, riya, this_month, hours_a_day(1), office=True)
    assert care_lines(c, riya) == [("service", 2000)]


def test_a_parent_books_only_a_child_of_their_own_family(school):
    c, s = school
    other = fee_rows.a_family(c, s)
    theirs = a_kid(c, s, other, date(2022, 8, 3))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with c.transaction():
            parent_book(c, s, s["parent"], theirs, next_month(), hours_a_day(1))


def test_a_booking_for_a_child_with_no_school_place_works(school):
    c, s = school
    kabir = a_kid(c, s, s["family"], date(2025, 1, 15), school_place=False)
    assert not c.execute("select 1 from year_programme where child_id = %s", (kabir,)).fetchone()
    book(c, s, kabir, JAN, KABIR)
    assert care_lines(c, kabir) == [("service", 18700)]


def test_a_booking_and_its_slots_are_never_edited(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    b = book(c, s, riya, JAN, RIYA)
    for sql in (
        "update care_booking set fee = 1 where id = %s",
        "delete from care_booking_slot where booking_id = %s",
    ):
        with pytest.raises(psycopg.errors.RaiseException):
            with c.transaction():
                c.execute(sql, (b,))


def test_a_payment_claim_never_moves_the_balance(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    book(c, s, riya, JAN, RIYA)
    before = balance(c, s["family"])
    made = claim(c, s["parent"])
    assert balance(c, s["family"]) == before == 7200
    row = c.execute(
        "select status, family_id, fee_payment_id from pii.payment_claim where id = %s", (made,)
    ).fetchone()
    assert row == {"status": "submitted", "family_id": s["family"], "fee_payment_id": None}


def test_accepting_a_claim_records_exactly_one_payment_by_transfer_with_its_reference(school):
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    book(c, s, riya, JAN, RIYA)
    made = claim(c, s["parent"], amount=7200)
    pay = decide(c, s, made, True, amount=7000)  # the office records what reached the bank
    rows = c.execute(
        "select id, amount, route, reference from fee_payment where family_id = %s", (s["family"],)
    ).fetchall()
    assert rows == [{"id": pay, "amount": 7000, "route": "transfer", "reference": "435912887104"}]
    got = c.execute("select status, fee_payment_id from pii.payment_claim where id = %s", (made,)).fetchone()
    assert got == {"status": "accepted", "fee_payment_id": pay}
    assert balance(c, s["family"]) == 200
    with pytest.raises(psycopg.errors.RaiseException):
        with c.transaction():
            decide(c, s, made, True)
    assert (
        c.execute("select count(*) as n from fee_payment where family_id = %s", (s["family"],)).fetchone()[
            "n"
        ]
        == 1
    )


def test_a_rejected_claim_says_why_and_records_no_payment(school):
    c, s = school
    made = claim(c, s["parent"])
    with pytest.raises(psycopg.Error):
        with c.transaction():
            decide(c, s, made, False, reason=" ")
    decide(c, s, made, False, reason="No credit with ref 435912887104 on 20 Dec.")
    got = c.execute(
        "select status, reason, fee_payment_id from pii.payment_claim where id = %s", (made,)
    ).fetchone()
    assert got == {
        "status": "rejected",
        "reason": "No credit with ref 435912887104 on 20 Dec.",
        "fee_payment_id": None,
    }
    assert not c.execute("select 1 from fee_payment where family_id = %s", (s["family"],)).fetchone()


def test_the_rates_and_where_to_pay_are_seeded_rows(school):
    c, s = school
    rates = c.execute(
        "select from_months, to_months, rupees_per_daily_hour from care_rate where tenant_id = %s order by from_months",
        (s["tenant"],),
    ).fetchall()
    assert [tuple(r.values()) for r in rates] == [(0, 18, 3000), (18, 36, 2200), (36, None, 2000)]
    pay_to = c.execute(
        "select value from config where tenant_id = %s and key = 'fees.pay_to'", (s["tenant"],)
    ).fetchone()["value"]
    assert pay_to["upi"] == "creducationtechnologies@icici"
    assert (pay_to["account_number"], pay_to["ifsc"]) == ("098505005611", "ICIC0000985")


def test_a_version_from_before_slabs_reads_as_its_fee_over_the_slabs_its_start_covered(school):
    # live rows booked before 20270308120000 have no slab_fees: a half month from the 18th (Rs 3,600) is slabs [0, 1,800, 1,800]
    c, s = school
    riya = a_kid(c, s, s["family"], date(2022, 8, 3))
    first = book(c, s, riya, JAN, starting(RIYA, date(2027, 1, 18)))
    c.execute("alter table care_booking disable trigger user")
    c.execute("update care_booking set slab_fees = null, fee = 3600 where id = %s", (first,))
    c.execute("alter table care_booking enable trigger user")
    # from the 22nd: 8.5 h x 2,000 = 17,000 a month -> slab 3 = 5,666.67; slab 2 keeps 1,800
    second = book(c, s, riya, JAN, starting(KABIR, date(2027, 1, 22)))
    assert fee_of(c, second) == round(1800 + 17000 / 3)


def test_one_child_who_cannot_be_carried_does_not_stop_the_others(school):
    c, s = school
    fine, no_birthday = (a_kid(c, s, s["family"], date(2022, 8, 3)) for _ in range(2))
    book(c, s, fine, JAN, RIYA)
    book(c, s, no_birthday, JAN, RIYA)
    c.execute("update pii.child set birthday = null where child_id = %s", (no_birthday,))
    assert c.execute("select care_carry(%s, %s, 'carry test') as n", (s["tenant"], FEB)).fetchone()["n"] == 1
    booked = {r["child_id"] for r in c.execute("select child_id from care_booking where month = %s", (FEB,))}
    assert fine in booked and no_birthday not in booked
    with pytest.raises(psycopg.errors.RaiseException):
        with c.transaction():
            c.execute("select care_carry(%s, %s, 'carry test')", (s["tenant"], date(2027, 2, 15)))
