"""The ticket clock (engine/desk/clock.py, ADR 0233 item 4): when a reply is due. Pure code, no database: every day is
named in the test. 2027-03-01 is a Monday."""

import datetime as dt
from zoneinfo import ZoneInfo

import pytest

from engine.desk import clock

ZONE = "Asia/Kolkata"  # the school.time_zone setting
IST = ZoneInfo(ZONE)
HOURS = {"start": "08:00", "end": "18:00", "weekdays": [1, 2, 3, 4, 5]}
MON = dt.date(2027, 3, 1)


def at(day: int, hour: int, minute: int = 0) -> dt.datetime:
    """March 2027 on the school's clock: day 1 is a Monday."""
    return dt.datetime(2027, 3, day, hour, minute, tzinfo=IST)


def due(*args):
    return clock.due(*args, ZONE)


def school(start, minutes, closed=()):
    return due(start, minutes, "school", HOURS, set(closed))


def test_an_always_clock_runs_through_the_night_and_the_weekend():
    assert due(at(5, 22), 60, "always", HOURS, set()) == at(5, 23)  # Friday night
    assert due(at(5, 23, 30), 60, "always", HOURS, set()) == at(6, 0, 30)  # into Saturday
    assert due(at(6, 10), 30, "always", None, {dt.date(2027, 3, 6)}) == at(6, 10, 30)  # a holiday too


def test_a_school_clock_counts_only_the_school_hours():
    assert school(at(1, 9), 120) == at(1, 11)  # inside the day
    assert school(at(1, 17), 120) == at(2, 9)  # one hour tonight, one tomorrow morning
    assert school(at(1, 8), 600) == at(1, 18)  # a school day's worth ends at closing time exactly
    assert school(at(1, 8, 1), 600) == at(2, 8, 1)  # a minute later, it spills to the next day
    assert school(at(1, 9), 3000) == at(
        8, 9
    )  # 50 school hours: nine left of Monday, forty more, one into next Monday


def test_a_ticket_opened_outside_the_hours_starts_at_the_next_opening():
    assert school(at(1, 7), 60) == at(1, 9)  # before opening
    assert school(at(1, 19), 60) == at(2, 9)  # after closing
    assert school(at(5, 19), 60) == at(8, 9)  # Friday evening waits for Monday
    assert school(at(6, 11), 60) == at(8, 9)  # a Saturday
    assert school(at(7, 11), 30) == at(8, 8, 30)  # a Sunday
    assert school(at(1, 18), 60) == at(2, 9)  # at closing time itself, nothing is left of today


def test_a_holiday_is_not_counted():
    friday = dt.date(2027, 3, 5)
    assert school(at(4, 17, 30), 60, {friday}) == at(8, 8, 30)  # half an hour Thursday, then Monday
    assert school(at(5, 9), 60, {friday}) == at(8, 9)  # opened on the holiday itself
    assert school(at(1, 17), 120, {dt.date(2027, 3, 2), dt.date(2027, 3, 3)}) == at(
        4, 9
    )  # two holidays in a row


def test_a_holiday_on_a_weekend_changes_nothing():
    assert school(at(5, 17), 120, {dt.date(2027, 3, 6), dt.date(2027, 3, 7)}) == at(8, 9)


def test_the_school_decides_its_own_weekdays_and_hours():
    saturday = {"start": "09:00", "end": "13:00", "weekdays": [1, 2, 3, 4, 5, 6]}
    assert due(at(6, 12), 120, "school", saturday, set()) == at(
        8, 10
    )  # one hour left on Saturday, one Monday
    assert due(at(1, 8), 60, "school", saturday, set()) == at(1, 10)  # opens at nine, not eight


def test_no_hours_means_the_default_hours():
    assert due(at(1, 9), 60, "school", None, set()) == at(1, 10)
    assert due(at(1, 9), 60, "school", {}, set()) == at(1, 10)
    assert clock.is_open(MON, None, set()) and not clock.is_open(dt.date(2027, 3, 6), None, set())
    assert not clock.is_open(MON, HOURS, {MON})


def test_a_moment_in_another_zone_is_converted_and_the_answer_is_the_schools():
    utc = dt.datetime(2027, 3, 1, 3, 30, tzinfo=dt.UTC)  # 09:00 in Pune
    got = due(utc, 60, "school", HOURS, set())
    assert got == at(1, 10) and got.utcoffset() == dt.timedelta(hours=5, minutes=30)
    late = dt.datetime(2027, 3, 1, 13, 0, tzinfo=dt.UTC)  # 18:30 in Pune: after closing
    assert due(late, 60, "school", HOURS, set()) == at(2, 9)
    assert due(utc, 60, "always", HOURS, set()) == at(1, 10)


def test_nothing_is_guessed():
    with pytest.raises(ValueError, match="time zone"):
        due(dt.datetime(2027, 3, 1, 9), 60, "school", HOURS, set())
    with pytest.raises(ValueError, match="clock"):
        due(at(1, 9), 60, "weekdays", HOURS, set())
    with pytest.raises(ValueError, match="negative"):
        due(at(1, 9), -1, "school", HOURS, set())
    for bad in (
        {"start": "18:00", "end": "08:00", "weekdays": [1]},
        {"start": "08:00", "end": "08:00", "weekdays": [1]},
        {"start": "08:00", "end": "18:00", "weekdays": []},
        {"start": "08:00", "end": "18:00", "weekdays": [8]},
    ):
        with pytest.raises(ValueError, match="cannot be counted"):
            due(at(1, 9), 60, "school", bad, set())


def test_a_school_that_is_never_open_is_refused_not_looped_on():
    class Always:
        def __contains__(self, _):
            return True

    with pytest.raises(ValueError, match="no time"):
        due(at(1, 9), 60, "school", HOURS, Always())


def test_the_zone_is_the_callers_not_the_codes():
    start = dt.datetime(2027, 3, 1, 9, 0, tzinfo=dt.UTC)  # 09:00 in London
    got = clock.due(start, 60, "school", HOURS, set(), "Europe/London")
    assert got == dt.datetime(2027, 3, 1, 10, 0, tzinfo=ZoneInfo("Europe/London"))
    assert clock.due(start, 60, "school", HOURS, set(), ZONE) == at(
        1, 15, 30
    )  # the same moment on Pune's clock
