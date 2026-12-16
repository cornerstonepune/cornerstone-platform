"""The ticket clock (ADR 0233 item 4): when a reply is due. Pure: no database, no I/O, no `now()`; everything it needs
comes in as an argument, so a test can say exactly which day it is.

A level's clock is 'always' (the minutes run through nights, weekends and holidays: an urgent ticket) or 'school' (only
minutes inside the school's hours on a school day count). The school's hours are the config setting
`tickets.school_hours` and its closed days the days every campus marked a holiday; both are read by the caller. Every
moment is the school's own, in the zone the caller names (the setting `school.time_zone`, the one clock; its name is
written in the seed and nowhere in code); a moment given in another zone is converted, and the answer is in the school's.
"""

import datetime as dt
from collections.abc import Collection, Mapping
from typing import Any
from zoneinfo import ZoneInfo

CLOCKS = ("school", "always")
DEFAULT_HOURS: dict[str, Any] = {"start": "08:00", "end": "18:00", "weekdays": [1, 2, 3, 4, 5]}
MAX_DAYS = 3650  # a school closed for ten years is a setting gone wrong, not a deadline


def _time(raw: str) -> dt.time:
    return dt.time.fromisoformat(raw)


def _opening(hours: Mapping[str, Any] | None) -> tuple[dt.time, dt.time, frozenset[int]]:
    """The hours setting as (opens, closes, ISO weekdays). Missing or empty → the default hours. A setting that cannot
    be counted on (closes at or before it opens, no weekday, a weekday not 1-7) → ValueError, never a guess."""
    h = {**DEFAULT_HOURS, **(hours or {})}
    opens, closes = _time(h["start"]), _time(h["end"])
    days = frozenset(int(d) for d in h["weekdays"])
    if closes <= opens or not days or not days <= {1, 2, 3, 4, 5, 6, 7}:
        raise ValueError("the school's hours cannot be counted")
    return opens, closes, days


def is_open(day: dt.date, hours: Mapping[str, Any] | None, closed_days: Collection[dt.date]) -> bool:
    """True when `day` is a school day: one of the setting's weekdays and not in `closed_days`."""
    _, _, days = _opening(hours)
    return day.isoweekday() in days and day not in closed_days


def due(
    start: dt.datetime,
    minutes: int,
    clock: str,
    hours: Mapping[str, Any] | None,
    closed_days: Collection[dt.date],
    zone: str,
) -> dt.datetime:
    """The moment a reply opened at `start` (timezone-aware) is due after `minutes`, as a moment in `zone` (the school's
    `school.time_zone`, an IANA name).

    'always' → start + minutes. 'school' → only minutes inside `hours` ({"start": "HH:MM", "end": "HH:MM", "weekdays":
    [ISO weekdays]}) on a day not in `closed_days` count: a ticket opened outside the hours (evening, weekend, a holiday)
    starts counting at the next opening, and a wait that does not fit in a day goes on the next school day. A reply
    that fits exactly to closing time is due at closing time. A start without a zone, an unknown clock or a negative
    `minutes` → ValueError."""
    if start.tzinfo is None:
        raise ValueError("a start needs its time zone")
    if clock not in CLOCKS:
        raise ValueError("a clock is 'school' or 'always'")
    if minutes < 0:
        raise ValueError("minutes cannot be negative")
    here = ZoneInfo(zone)
    at = start.astimezone(here)
    if clock == "always":
        return at + dt.timedelta(minutes=minutes)
    opens, closes, _ = _opening(hours)
    left = dt.timedelta(minutes=minutes)
    day = at.date()
    for _ in range(MAX_DAYS):
        if is_open(day, hours, closed_days):
            begin = max(at, dt.datetime.combine(day, opens, here))
            end = dt.datetime.combine(day, closes, here)
            if begin < end:
                room = end - begin
                if left <= room:
                    return begin + left
                left -= room
        day += dt.timedelta(days=1)
    raise ValueError("the school's hours leave no time to count")


def open_minutes(
    start: dt.datetime,
    end: dt.datetime,
    clock: str,
    hours: Mapping[str, Any] | None,
    closed_days: Collection[dt.date],
    zone: str,
) -> float:
    """The minutes from `start` to `end` (both timezone-aware) that count on `clock`: 'always' → every minute; 'school'
    → only those inside `hours` on a day not in `closed_days` (so a night, a weekend or a holiday adds none). `end`
    before `start` → 0. An unknown clock → ValueError."""
    if start.tzinfo is None or end.tzinfo is None:
        raise ValueError("a moment needs its time zone")
    if clock not in CLOCKS:
        raise ValueError("a clock is 'school' or 'always'")
    if end <= start:
        return 0.0
    if clock == "always":
        return (end - start).total_seconds() / 60
    here = ZoneInfo(zone)
    a, b = start.astimezone(here), end.astimezone(here)
    opens, closes, _ = _opening(hours)
    total = 0.0
    day = a.date()
    while day <= b.date():
        if is_open(day, hours, closed_days):
            lo = max(a, dt.datetime.combine(day, opens, here))
            hi = min(b, dt.datetime.combine(day, closes, here))
            if hi > lo:
                total += (hi - lo).total_seconds() / 60
        day += dt.timedelta(days=1)
    return total
