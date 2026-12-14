"""The parent tickets' dashboard doors (supabase/migrations/20270420090000_parent_tickets.sql, ADR 0233): how the school
is doing, one row per type, class, level or educator, kept to the classes the caller sees. Every ticket, time and name is
made up; the times are set exactly (minutes from "now", which is fixed inside the transaction) and rolled back."""

import datetime as dt
import os
from zoneinfo import ZoneInfo

import psycopg.errors
import pytest

from engine.core import db
from tests import ticket_rows as tr

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
DAY = 1440
ASHA, BEN = "Asha (K2 F educator)", "Ben (K2 G educator)"


@pytest.fixture
def school():
    with db.connect() as c:
        yield tr.a_ticket_school(c)
        c.rollback()


def make(s, conv, label, type_code, level, age_days, *, replied=None, due=600, resolved=None, actor=None):
    """A ticket opened `age_days` days ago (minutes after it: its reply, its deadline, its close). → its age in minutes."""
    age = int(age_days * DAY)
    at = f"now() - make_interval(mins => {age})"
    after = lambda m: None if m is None else f"{at} + make_interval(mins => {m})"  # noqa: E731
    row = (
        s["c"]
        .execute(
            f"insert into ticket (tenant_id, source, conversation, class_label, type_code, level, state, opened_at,"
            f" reply_due, replied_at, resolved_at) values (%s, 'whatsapp', %s, %s, %s, %s, %s, {at}, {after(due)},"
            f" {after(replied) or 'null'}, {after(resolved) or 'null'}) returning id",
            (s["tenant"], conv, label, type_code, level, "resolved" if resolved is not None else "open"),
        )
        .fetchone()
    )
    if replied is not None:
        s["c"].execute(
            f"insert into ticket_event (tenant_id, ticket_id, kind, actor, at) values (%s, %s, 'replied', %s, {after(replied)})",
            (s["tenant"], row["id"], actor),
        )
    return row["id"], age


@pytest.fixture
def day(school):
    """Seven tickets: A..E opened in the last 30 days, F and G older (F closed, G still open and late)."""
    s = school
    ids = {}
    ages = {}
    for key, args, kw in (
        ("A", (7001, "class-k2-f", "transport", 2, 2), dict(replied=60, due=600, resolved=300, actor=ASHA)),
        ("B", (7002, "class-k2-f", "transport", 2, 3), dict(replied=180, due=120, actor=ASHA)),
        ("C", (7003, "class-k2-f", "absence", 2, 1), dict(due=DAY - 60)),  # late: due an hour ago
        ("D", (7004, "class-k2-g", "absence", 2, 4), dict(replied=30, due=600, resolved=90, actor=BEN)),
        ("E", (7005, None, None, 3, 1 / 24), dict(due=120)),  # the office's, not sorted, due in an hour
        ("F", (7006, "class-k2-f", "transport", 2, 40), dict(replied=60, due=600, resolved=120, actor=ASHA)),
        ("G", (7007, "class-k2-f", "transport", 2, 45), dict(due=600)),  # long late
    ):
        ids[key], ages[key] = make(s, *args, **kw)
    s["c"].execute(
        "insert into ticket_event (tenant_id, ticket_id, kind, actor, at) values (%s, %s, 'reopened', 'engine',"
        " now() - interval '1 day')",
        (s["tenant"], ids["A"]),
    )
    s["ids"], s["ages"] = ids, ages
    return s


def dash(s, who, days, group, **kw):
    return tr.as_staff(s, who, "select * from public.ticket_dashboard(%s, %s)", (days, group), **kw)


def by_key(rows):
    return {r["group_key"]: r for r in rows}


def week_slots(s, ages):
    """The expected weekly counts for tickets of these ages in minutes: the last 8 ISO weeks, oldest first."""
    c = s["c"]
    zone = ZoneInfo(
        c.execute(
            "select value #>> '{}' as v from config where tenant_id = %s and key = 'school.time_zone'",
            (s["tenant"],),
        ).fetchone()["v"]
    )
    now = c.execute("select now() as n").fetchone()["n"].astimezone(zone)
    monday = (now - dt.timedelta(days=now.weekday())).date()
    out = [0] * 8
    for age in ages:
        opened = (now - dt.timedelta(minutes=age)).date()
        idx = (monday - (opened - dt.timedelta(days=opened.weekday()))).days // 7
        if 0 <= idx <= 7:
            out[7 - idx] += 1
    return out


def test_by_type_counts_medians_missed_and_reopened(day):
    s = day
    rows = dash(s, "office", 30, "type")
    assert [r["group_label"] for r in rows] == [
        "Absence",
        "Transport",
        "Not sorted yet",
    ]  # the school's order, unsorted last
    absence, transport, none = rows
    assert (absence["tickets"], absence["open_now"], absence["late_now"]) == (2, 1, 1)
    assert (absence["median_first_reply_minutes"], absence["median_resolve_minutes"]) == (
        30,
        90,
    )  # only D replied
    assert (absence["missed_pct"], absence["reopened"]) == (
        50,
        0,
    )  # C unanswered past its deadline; D on time
    # transport in 30 days: A and B (F and G are older). G is open and late, so it is in "now".
    assert (transport["tickets"], transport["open_now"], transport["late_now"]) == (2, 2, 1)
    assert (transport["median_first_reply_minutes"], transport["median_resolve_minutes"]) == (
        120,
        300,
    )  # 60 and 180; A only
    assert (transport["missed_pct"], transport["reopened"]) == (
        50,
        1,
    )  # B answered after its deadline; A's reopening
    assert (none["tickets"], none["open_now"], none["late_now"], none["median_first_reply_minutes"]) == (
        1,
        1,
        0,
        None,
    )
    assert none["missed_pct"] == 0 and none["median_resolve_minutes"] is None


def test_the_weekly_counts_are_eight_weeks_oldest_first_with_zeros(day):
    s = day
    rows = by_key(dash(s, "office", 7, "type"))
    ages = s["ages"]
    assert rows["transport"]["weekly"] == week_slots(s, [ages[k] for k in "ABFG"])
    assert rows["absence"]["weekly"] == week_slots(s, [ages[k] for k in "CD"])
    assert all(len(r["weekly"]) == 8 for r in rows.values())
    assert 0 in rows["absence"]["weekly"]  # zeros are kept, not left out
    # the period changes the counts but not the sparkline; a 7-day view still shows what is late now
    assert rows["transport"]["tickets"] == 2 and rows["transport"]["late_now"] == 1
    narrow = by_key(dash(s, "office", 1, "type"))  # in the last day: only the office's ticket E
    assert (
        narrow["-"]["tickets"] == 1
        and narrow["transport"]["tickets"] == 0
        and narrow["transport"]["open_now"] == 2
    )


def test_by_class_names_the_class_and_the_office(day):
    s = day
    name = (
        s["c"]
        .execute("select name from grade where tenant_id = %s and code = 'K2'", (s["tenant"],))
        .fetchone()["name"]
    )
    rows = dash(s, "office", 30, "class")
    assert [r["group_label"] for r in rows] == [f"{name} F", f"{name} G", "Office"]
    assert [r["tickets"] for r in rows] == [3, 1, 1]


def test_by_level_and_by_educator(day):
    s = day
    levels = dash(s, "office", 30, "level")
    assert [(r["group_label"], r["tickets"]) for r in levels] == [
        ("Level 3 · High", 1),
        ("Level 2 · Normal", 4),
    ]
    people = dash(s, "office", 30, "educator")
    assert [(r["group_label"], r["tickets"]) for r in people] == [(ASHA, 2), (BEN, 1), ("Not replied yet", 2)]
    assert (
        people[0]["median_first_reply_minutes"] == 120
    )  # the actor of each ticket's first reply: A at 60, B at 180


def test_an_educator_sees_only_the_class_they_teach(day):
    s = day
    mine = dash(s, "teacher", 30, "class")
    assert [(r["group_key"], r["tickets"]) for r in mine] == [("class-k2-f", 3)]
    theirs = dash(s, "teacher2", 30, "type")
    assert [(r["group_key"], r["tickets"]) for r in theirs] == [("absence", 1)]
    both = tr.as_staff(s, "teacher", "select * from public.ticket_dashboard_totals(30)")[0]
    assert (both["tickets"], both["open_now"], both["late_now"]) == (
        3,
        3,
        2,
    )  # A, B, C in the window; B, C, G open; C, G late


def test_the_totals_row(day):
    s = day
    row = tr.as_staff(s, "office", "select * from public.ticket_dashboard_totals(30)")[0]
    assert (row["tickets"], row["open_now"], row["late_now"]) == (5, 4, 2)
    assert (row["median_first_reply_minutes"], row["missed_pct"]) == (
        60,
        40,
    )  # B and C missed, of five with a deadline


def test_a_member_of_staff_without_the_right_gets_nothing_and_the_inputs_are_checked(day):
    s = day
    who = s["office_only"]
    assert dash(s, None, 30, "type", entry=who) == []
    assert tr.as_staff(s, None, "select * from public.ticket_dashboard_totals(30)", entry=who) == []
    assert len(dash(s, "founder", 30, "type")) == 3  # founders read every class (ADR 0233 item 16)
    for days, group in ((0, "type"), (401, "type"), (30, "name"), (None, "type"), (30, None)):
        with pytest.raises(psycopg.errors.RaiseException):
            dash(s, "office", days, group)
    assert dash(s, "office", 400, "type") and dash(s, "office", 1, "type")  # the ends are accepted


def test_an_empty_school_has_no_rows(school):
    assert dash(school, "office", 30, "type") == []
    row = tr.as_staff(school, "office", "select * from public.ticket_dashboard_totals(30)")[0]
    assert (row["tickets"], row["open_now"], row["median_first_reply_minutes"], row["missed_pct"]) == (
        0,
        0,
        None,
        None,
    )


def test_a_parent_writing_again_does_not_improve_the_first_reply_or_erase_a_missed_deadline(school):
    s = school
    # answered 3 hours after opening, an hour past its 2-hour deadline (the tick recorded the miss); then the parent
    # wrote again and the second wait was answered in 5 minutes, before its new deadline
    tid, _ = make(s, 7101, "class-k2-f", "transport", 2, 1, replied=180, due=120, actor=ASHA)
    s["c"].execute(
        "insert into ticket_event (tenant_id, ticket_id, kind, actor, step, due, at)"
        " values (%s, %s, 'escalated', 'engine', 1, now() - make_interval(mins => 1320), now() - make_interval(mins => 1300))",
        (s["tenant"], tid),
    )
    s["c"].execute(
        "update ticket set replied_at = now() - make_interval(mins => 595), reply_due = now() - interval '1 minute'"
        " where id = %s",
        (tid,),
    )
    row = tr.as_staff(s, "office", "select * from public.ticket_dashboard_totals(30)")[0]
    assert row["median_first_reply_minutes"] == 180 and row["missed_pct"] == 100
