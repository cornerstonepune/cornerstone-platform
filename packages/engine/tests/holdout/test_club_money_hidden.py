"""After-school clubs (ticket #1138; ADR 0159 items 12-13, ADR 0170): the money and access rules the database holds, so the
parent's page, the office's desk and the engine go through the same doors (club_place_set, club_charge, pii.parent_club,
pii.parent_clubs). Hidden: money, privacy and the database's own refusals. Every person is made up; rolled back."""

import json
import os
from datetime import date

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

JAN = date(2027, 1, 1)
FEB = date(2027, 2, 1)
MAR = date(2027, 3, 1)


def next_month():
    today = date.today()
    return date(today.year + (today.month == 12), today.month % 12 + 1, 1)


def add_months(m, n):
    k = m.year * 12 + m.month - 1 + n
    return date(k // 12, k % 12 + 1, 1)


def window(c, s, closes_on_day):
    # 31 holds next month's window open all this month; 0 closes it (it closed on the last day of last month)
    c.execute(
        "update config set value = jsonb_set(value, '{closes_on_day}', %s::jsonb) where tenant_id = %s"
        " and key = 'care.booking_window'",
        (json.dumps(closes_on_day), s["tenant"]),
    )


def a_parent(c, s, family):
    return c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], family),
    ).fetchone()["id"]


def a_club(c, s, name, fee, *, min_age_months=36, capacity=None, days=(2, 4), at=("15:00", "16:00")):
    club = c.execute(
        "insert into club (tenant_id, campus_id, name, min_age_months, monthly_fee, capacity)"
        " values (%s, %s, %s, %s, %s, %s) returning id",
        (s["tenant"], s["neev"], name, min_age_months, fee, capacity),
    ).fetchone()["id"]
    for d in days:
        c.execute(
            "insert into club_session (club_id, tenant_id, weekday, starts_at, ends_at) values (%s, %s, %s, %s, %s)",
            (club, s["tenant"], d, *at),
        )
    return club


def office_sets(c, s, kid, club, month, join=True):
    return c.execute(
        "select club_place_set(%s, %s, %s, %s, %s, 'the office', true) as id",
        (s["tenant"], kid, club, month, join),
    ).fetchone()["id"]


def parent_sets(c, parent, kid, club, month, join=True):
    return c.execute(
        "select pii.parent_club(%s, %s, %s, %s, %s) as id", (parent, kid, club, month, join)
    ).fetchone()["id"]


def club_lines(c, kid):
    return [
        (r["kind"], r["service_month"], r["amount"])
        for r in c.execute(
            "select kind, service_month, amount from fee_charge where child_id = %s and club_place_id is not null"
            " order by service_month, created_at, kind = 'reversal'",
            (kid,),
        ).fetchall()
    ]


@pytest.fixture
def school(monkeypatch):
    """A school of its own, with fee plans covering January to March 2027 and next month."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        this = date.today().replace(day=1)
        for m in (JAN, add_months(this, -1), this, next_month()):
            if not c.execute(
                "select 1 from fee_plan where tenant_id = %s and %s between starts_on and ends_on",
                (s["tenant"], m),
            ).fetchone():
                c.execute(
                    "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent,"
                    " pay_in_full_percent, benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days,"
                    " rules) values (%s, %s, %s, %s + interval '1 year' - interval '1 day', 0, 0, 0, 0, 0, 0, 0, 'copied')",
                    (s["tenant"], f"club test {m}", m, m),
                )
        s["family"] = fee_rows.a_family(c, s)
        s["parent"] = a_parent(c, s, s["family"])
        yield c, s
        c.rollback()


def test_another_familys_child_is_refused_and_nothing_is_charged(school):
    c, s = school
    window(c, s, 31)
    other_family = fee_rows.a_family(c, s)
    theirs = fee_rows.a_child(c, s, other_family, "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Taekwondo (test)", 1500)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        parent_sets(c, s["parent"], theirs, club, next_month())
    c.rollback()


def test_the_parents_read_shows_only_their_own_children(school):
    c, s = school
    window(c, s, 31)
    mine = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    other_family = fee_rows.a_family(c, s)
    theirs = fee_rows.a_child(c, s, other_family, "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Skating (test)", 1500)
    office_sets(c, s, theirs, club, next_month())
    rows = c.execute("select * from pii.parent_clubs(%s)", (s["parent"],)).fetchall()
    assert {r["child_id"] for r in rows} == {mine}
    assert [(r["club"], r["monthly_fee"], r["place_id"]) for r in rows] == [("Skating (test)", 1500, None)]


def test_joining_twice_charges_the_month_once(school):
    c, s = school
    window(c, s, 31)
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Taekwondo (test)", 1500)
    first = parent_sets(c, s["parent"], riya, club, next_month())
    again = parent_sets(c, s["parent"], riya, club, next_month())
    assert first == again
    # the monthly run for the same month changes nothing either
    assert (
        c.execute("select club_charge(%s, %s, null, 'the run') as n", (s["tenant"], next_month())).fetchone()[
            "n"
        ]
        == 0
    )
    assert club_lines(c, riya) == [("service", next_month(), 1500)]
    line = c.execute(
        "select service, label, family_id, due_on from fee_charge where club_place_id = %s", (first,)
    ).fetchone()
    assert line["service"] == "after_school" and line["family_id"] == s["family"]
    assert line["label"].startswith("Taekwondo (test), ")
    # Chess is Rs 1,800 (ADR 0159 item 12): the club's own row, never a constant
    chess = a_club(c, s, "Chess (test)", 1800, min_age_months=60)
    office_sets(c, s, riya, chess, JAN)
    assert ("service", JAN, 1800) in club_lines(c, riya)


def test_each_later_month_is_charged_once_by_the_run_and_a_stop_keeps_what_was_charged(school):
    c, s = school
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Gymnastics (test)", 1500)
    place = office_sets(c, s, riya, club, JAN)
    assert (
        c.execute("select club_charge(%s, %s, null, 'the run') as n", (s["tenant"], FEB)).fetchone()["n"] == 1
    )
    assert (
        c.execute("select club_charge(%s, %s, null, 'the run') as n", (s["tenant"], FEB)).fetchone()["n"] == 0
    )
    # stopped from March: January and February stay charged; March is never charged
    assert office_sets(c, s, riya, club, MAR, join=False) == place
    assert (
        c.execute("select club_charge(%s, %s, null, 'the run') as n", (s["tenant"], MAR)).fetchone()["n"] == 0
    )
    assert club_lines(c, riya) == [("service", JAN, 1500), ("service", FEB, 1500)]
    # stopped from February instead (the office, after the run): February's line is reversed, January's stays
    kabir = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    office_sets(c, s, kabir, club, JAN)
    c.execute("select club_charge(%s, %s, null, 'the run')", (s["tenant"], FEB))
    office_sets(c, s, kabir, club, FEB, join=False)
    assert club_lines(c, kabir) == [("service", JAN, 1500), ("service", FEB, 1500), ("reversal", FEB, -1500)]


def test_a_parent_is_refused_after_the_window_closes_in_words_that_send_them_to_whatsapp(school):
    c, s = school
    window(c, s, 0)
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Taekwondo (test)", 1500)
    with pytest.raises(psycopg.errors.RaiseException, match="message the school on WhatsApp") as e:
        parent_sets(c, s["parent"], riya, club, next_month())
    assert e.value.diag.message_hint == "club_window_closed"
    c.rollback()


def test_under_the_minimum_age_or_full_is_refused(school):
    c, s = school
    window(c, s, 31)
    # five years old only from the month after next: under Chess's 60 months next month
    young = fee_rows.a_child(
        c, s, s["family"], "N", birthday=date(next_month().year - 5, next_month().month, 1)
    )
    chess = a_club(c, s, "Chess (test)", 1800, min_age_months=60)
    with pytest.raises(psycopg.errors.RaiseException, match="from age 5") as e:
        office_sets(c, s, young, chess, next_month())
    assert e.value.diag.message_hint == "club_too_young"
    c.rollback()


def test_a_full_club_is_refused(school):
    c, s = school
    a = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    b = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    vocals = a_club(c, s, "Vocals (test)", 1500, capacity=1)
    office_sets(c, s, a, vocals, JAN)
    with pytest.raises(psycopg.errors.RaiseException, match="full for January") as e:
        office_sets(c, s, b, vocals, JAN)
    assert e.value.diag.message_hint == "club_full"
    c.rollback()


def test_a_club_hour_is_not_charged_as_daycare(school):
    # Nimish, 7 Dec 2026 (ADR 0159 item 13): Riya's week around Taekwondo, Tue/Thu 3-4, is 18 hours of daycare
    # (Rs 7,200) and the club is its own Rs 1,500 line: January's total Rs 8,700, as the drawing's frame 4 adds it
    c, s = school
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Taekwondo (test)", 1500)
    office_sets(c, s, riya, club, JAN)
    week = [{"weekday": d, "starts_at": "13:30", "ends_at": "17:30"} for d in (1, 3, 5)] + [
        {"weekday": d, "starts_at": a, "ends_at": b}
        for d in (2, 4)
        for a, b in (("13:30", "15:00"), ("16:00", "17:30"))
    ]
    c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'the office', true)",
        (s["tenant"], riya, s["neev"], JAN, json.dumps(week)),
    )
    lines = c.execute(
        "select service, amount from fee_charge where child_id = %s and kind = 'service' and service_month = %s"
        " order by service",
        (riya, JAN),
    ).fetchall()
    assert [(r["service"], r["amount"]) for r in lines] == [("after_school", 1500), ("daycare", 7200)]


def test_a_parent_stops_a_place_after_its_first_month_with_the_month_their_read_offers(school):
    # the reviewer's case (PR #1198): the office put Riya in last month; this month and next were charged by the run.
    # Last month's and this month's windows have closed: the read offers next month, the first month still open.
    c, s = school
    window(c, s, 31)
    this = date.today().replace(day=1)
    last = add_months(this, -1)
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Taekwondo (test)", 1500)
    place = office_sets(c, s, riya, club, last)
    for m in (this, next_month()):
        c.execute("select club_charge(%s, %s, null, 'the run')", (s["tenant"], m))
    row = c.execute(
        "select place_id, last_charged, stop_month from pii.parent_clubs(%s) where child_id = %s and club_id = %s",
        (s["parent"], riya, club),
    ).fetchone()
    assert (row["place_id"], row["last_charged"], row["stop_month"]) == (place, next_month(), next_month())
    assert parent_sets(c, s["parent"], riya, club, row["stop_month"], join=False) == place
    assert c.execute("select to_month from club_place where id = %s", (place,)).fetchone()["to_month"] == this
    assert club_lines(c, riya) == [
        ("service", last, 1500),
        ("service", this, 1500),
        ("service", next_month(), 1500),
        ("reversal", next_month(), -1500),
    ]
    # a club of no fee joined for next month: nothing charged, and the stop it offers is the month after its first
    free = a_club(c, s, "Story club (test)", 0)
    kabir = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    first = parent_sets(c, s["parent"], kabir, free, next_month())
    row = c.execute(
        "select last_charged, stop_month from pii.parent_clubs(%s) where child_id = %s and club_id = %s",
        (s["parent"], kabir, free),
    ).fetchone()
    assert (row["last_charged"], row["stop_month"]) == (None, add_months(next_month(), 1))
    assert parent_sets(c, s["parent"], kabir, free, row["stop_month"], join=False) == first
    assert (
        c.execute("select to_month from club_place where id = %s", (first,)).fetchone()["to_month"]
        == next_month()
    )


def test_a_stop_in_the_first_month_is_refused_by_its_hint(school):
    c, s = school
    window(c, s, 31)
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    club = a_club(c, s, "Taekwondo (test)", 1500)
    parent_sets(c, s["parent"], riya, club, next_month())
    with pytest.raises(psycopg.errors.RaiseException) as e:
        parent_sets(c, s["parent"], riya, club, next_month(), join=False)
    assert e.value.diag.message_hint == "club_first_month"
    c.rollback()


def test_the_read_names_a_child_with_no_birthday_on_record(school):
    c, s = school
    window(c, s, 31)
    nobody = fee_rows.a_child(c, s, s["family"], "N", birthday=None)
    chess = a_club(c, s, "Chess (test)", 1800, min_age_months=60)
    row = c.execute(
        "select old_enough, no_birthday from pii.parent_clubs(%s) where child_id = %s and club_id = %s",
        (s["parent"], nobody, chess),
    ).fetchone()
    assert (row["old_enough"], row["no_birthday"]) == (False, True)
    with pytest.raises(psycopg.errors.RaiseException) as e:
        parent_sets(c, s["parent"], nobody, chess, next_month())
    assert e.value.diag.message_hint == "club_no_birthday"
    c.rollback()


def test_the_monthly_run_skips_inactive_clubs_and_children_who_left(school):
    c, s = school
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    kabir = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    closed = a_club(c, s, "Gymnastics (test)", 1500)
    open_ = a_club(c, s, "Skating (test)", 1500)
    office_sets(c, s, riya, closed, JAN)
    office_sets(c, s, kabir, open_, JAN)
    c.execute("update club set active = false where id = %s", (closed,))
    c.execute("update child set active = false where id = %s", (kabir,))
    assert (
        c.execute("select club_charge(%s, %s, null, 'the run') as n", (s["tenant"], FEB)).fetchone()["n"] == 0
    )
    assert club_lines(c, riya) == [("service", JAN, 1500)]
    assert club_lines(c, kabir) == [("service", JAN, 1500)]


def test_a_stopped_place_still_shows_in_its_last_month_and_is_not_offered_again(school):
    # the reviewer's case (PR #1198, second review): "Stop after January" leaves January charged; the read must still
    # show the January place (with its last month, and no stop), never "Join from January" (refused club_already_in)
    c, s = school
    window(c, s, 31)
    nxt = next_month()
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    chess = a_club(c, s, "Chess (test)", 1800)
    place = parent_sets(c, s["parent"], riya, chess, nxt)
    assert parent_sets(c, s["parent"], riya, chess, add_months(nxt, 1), join=False) == place

    def read():
        return c.execute(
            "select join_month, place_id, to_month, last_charged, stop_month from pii.parent_clubs(%s)"
            " where child_id = %s and club_id = %s",
            (s["parent"], riya, chess),
        ).fetchall()

    assert [tuple(r.values()) for r in read()] == [(nxt, place, nxt, nxt, None)]
    with pytest.raises(psycopg.errors.RaiseException) as e:
        c.execute("savepoint again")
        parent_sets(c, s["parent"], riya, chess, nxt)
    assert e.value.diag.message_hint == "club_already_in"
    c.execute("rollback to savepoint again")
    assert club_lines(c, riya) == [("service", nxt, 1800)]
    # a place the office opens for a later month does not double the row: the month's own place shows
    later = office_sets(c, s, riya, chess, add_months(nxt, 2))
    assert later != place
    assert [tuple(r.values()) for r in read()] == [(nxt, place, nxt, nxt, None)]


def test_what_a_parent_cannot_cause_is_refused_by_a_hint_too(school):
    c, s = school
    window(c, s, 31)
    riya = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 5, 1))
    gone = a_club(c, s, "Gymnastics (test)", 1500)
    c.execute("update club set active = false where id = %s", (gone,))
    with pytest.raises(psycopg.errors.RaiseException) as e:
        parent_sets(c, s["parent"], riya, gone, next_month())
    assert e.value.diag.message_hint == "club_not_found"
    c.rollback()
