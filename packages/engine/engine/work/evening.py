"""Work nudges, the evening note and the asker's alerts, the planning (ADR 0266). Pure, as `nudges.py`: rows and a moment go in, a
list of `nudges.Action`s comes out; `runner.py` reads the rows, asks and sends.

- The evening note: from `work.notes.evening.at` (18:00) for three hours, by push, the evening before a school day, to each
  person Work is open to who has a device: tomorrow's lessons, cover, duties and tasks due (counted by `on_me_for`).
- The asker: whoever asked for a task is told once when someone else marks it done and once when it goes late.
"""

import datetime as dt
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any
from zoneinfo import ZoneInfo

from engine.work.nudges import MORNING_AT, Action, Notes

EVENING_SPAN = dt.timedelta(
    hours=3
)  # an engine that was down at the time still sends the note until this long after it


@dataclass(frozen=True)
class Evening:
    """What one person has on the next school day, counted by the database: lessons, the classes she covers, the duties (title and
    start time) and the tasks due."""

    day: dt.date
    lessons: int = 0
    covers: tuple[str, ...] = ()
    duties: tuple[tuple[str, dt.time | None], ...] = ()
    tasks: int = 0

    def empty(self) -> bool:
        return not (self.lessons or self.covers or self.duties or self.tasks)


@dataclass(frozen=True)
class Asked:
    """A task someone asked for, as the asker's alerts read it."""

    id: Any
    title: str
    asker_id: Any
    owner_id: Any
    state: str
    due_on: dt.date | None
    done_by: Any = None
    alerted: Mapping[str, Any] = field(default_factory=dict)


def evening_open(notes: Notes, now: dt.datetime, zone: str) -> bool:
    """Whether it is the evening note's time: switched on, by push, from its hour for three hours (the school's own clock)."""
    if not (notes.evening_on and notes.push):
        return False
    clock = now.astimezone(ZoneInfo(zone))
    start = dt.datetime.combine(clock.date(), notes.evening_at, clock.tzinfo)
    return start <= clock < start + EVENING_SPAN


def plan_evening(
    days: Mapping[Any, Evening],
    eligible: Collection[Any],
    pushable: Collection[Any],
    notes: Notes,
    now: dt.datetime,
    zone: str,
    sent: Collection[Any],
) -> list[Action]:
    """The evening note: from `notes.evening_at` for three hours, by push, to each person Work is open to who has a device and was not
    told today. A person with nothing tomorrow is `empty`: the action carries `evening` with nothing in it, so the runner records
    the day and asks no more."""
    if not evening_open(notes, now, zone):
        return []
    return [
        Action("evening", who, (), ("push",), evening=ev)
        for who, ev in days.items()
        if who in eligible and who in pushable and who not in sent
    ]


def plan_asker(
    tasks: Iterable[Asked],
    eligible: Collection[Any],
    pushable: Collection[Any],
    notes: Notes,
    today: dt.date,
    school_day: bool,
    clock: dt.time,
) -> list[Action]:
    """Whoever asked for a task is told once when it is done by someone else (`asker_done`) and once when it is late (`asker_late`,
    on a school morning from 07:30). The step is recorded even when nothing can be sent, so it is never repeated; the first of the
    two a task has is decided by its state."""
    out: list[Action] = []
    for t in tasks:
        if t.asker_id is None or t.asker_id == t.owner_id or t.asker_id not in eligible:
            continue
        via = ("push",) if notes.push and t.asker_id in pushable else ()
        if t.state == "done":
            if "asker_done" not in t.alerted and t.done_by != t.asker_id:
                out.append(Action("asker_done", t.asker_id, (t.id,), via))
        elif (
            t.due_on
            and t.due_on < today
            and school_day
            and clock >= MORNING_AT
            and "asker_late" not in t.alerted
        ):
            out.append(Action("asker_late", t.asker_id, (t.id,), via))
    return out


def clock_words(t: dt.time | None) -> str:
    """A start time as hours and minutes, no 0 before the hour: 8:15."""
    return f"{t.hour}:{t.minute:02d}" if t else ""
