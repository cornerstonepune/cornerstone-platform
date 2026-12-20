"""Work nudges, the planning (ADR 0260 item 8): who is told what about their tasks and chats, and when. Pure: rows and a
moment go in, a list of `Action`s comes out. No database, no clock, no sending, so a test can say exactly which minute it
is. `runner.py` reads the rows, asks this module and sends (through `sending.py`).

- An urgent task, once given to its owner: a push at once; if `seen_at` is still empty 30 minutes after it, a WhatsApp
  (switched on and the number confirmed) or else an email (switched on). `task.alerted` keeps each step, so nothing is
  sent twice: {"push": ts, "fallback": ts, "fallback_via": "whatsapp"|"email"|"none"|"failed"}. The doors that change the
  owner, urgency or due date empty `alerted`, which starts the steps again for the new person or day.
- A late task (due before today, not done, due no more than LATE_DAYS ago): one push on a school morning from 07:30,
  recorded as {"late": ts}. Someone who gets the morning note that minute has it counted there instead.
- The morning note at 07:30 on a school day (until MORNING_END, for an engine that was down at 07:30): one message to each
  member of staff with open tasks: late, due today, urgent and the top five titles, with a link to /my-day?show=onme.
  Push when subscribed; WhatsApp only when switched on and the number confirmed; email when switched on.
- The evening note at 18:00 (`work.notes.evening`) when the next day is a school day: tomorrow's lessons, cover, duties and tasks
  due, by push, once a person a day (`plan_evening`). Whoever asked for a task is pushed once when it is marked Done and once when
  it goes late (`plan_asker`).
- A new chat message: a push to the other members of a direct chat or room and to everyone mentioned.
"""

import datetime as dt
import re
from collections import defaultdict
from collections.abc import Callable, Collection, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any
from zoneinfo import ZoneInfo

MORNING_AT = dt.time(7, 30)  # the note and the late push go out from here, on a school day
MORNING_END = dt.time(10, 0)  # an engine that was down at 07:30 still sends the note until here, never later
FALLBACK_AFTER = dt.timedelta(
    minutes=30
)  # an urgent task unseen this long after its push goes by WhatsApp or email
LATE_DAYS = 7  # a task late more than this long is the morning note's business, not a fresh push
TOP = 5  # titles in the morning note


# ------------------------------------------------------------------ pure planning


@dataclass(frozen=True)
class Task:
    id: Any
    title: str
    owner_id: Any
    urgent: bool = False
    due_on: dt.date | None = None
    state: str = "todo"
    seen_at: dt.datetime | None = None
    alerted: Mapping[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Contact:
    """How to reach a member of staff outside the website. `phone` is given only when `phone_ok` (the person said yes to
    the first WhatsApp: `pii.staff.phone_ok_at` is set)."""

    email: str | None = None
    phone: str | None = None
    phone_ok: bool = False


EVENING_AT = dt.time(18, 0)  # the default; the school's own is `work.notes.evening.at`


@dataclass(frozen=True)
class Notes:
    """The config row `work.notes`: the ways Work may nudge. WhatsApp and email start off; the evening note is on at 18:00."""

    push: bool = True
    email: bool = False
    whatsapp: bool = False
    evening_on: bool = True
    evening_at: dt.time = EVENING_AT

    @classmethod
    def of(cls, raw: Any) -> "Notes":
        d = raw if isinstance(raw, dict) else {}
        raw_ev = d.get("evening")
        ev: dict[str, Any] = raw_ev if isinstance(raw_ev, dict) else {}
        try:
            at = dt.time.fromisoformat(str(ev.get("at"))) if ev.get("at") else EVENING_AT
        except ValueError:
            at = EVENING_AT
        return cls(
            d.get("push") is not False,
            d.get("email") is True,
            d.get("whatsapp") is True,
            ev.get("on") is not False,
            at,
        )


@dataclass(frozen=True)
class Morning:
    late: int
    today: int
    urgent: int
    titles: tuple[str, ...]


@dataclass(frozen=True)
class Action:
    """One thing to do. `kind`: urgent_push | urgent_fallback | late_push | morning. `via`: the ways to use ("push",
    "whatsapp", "email"); empty means only record the step (nothing may be sent, or the person cannot be reached)."""

    kind: str
    staff_id: Any
    task_ids: tuple[Any, ...] = ()
    via: tuple[str, ...] = ()
    morning: Morning | None = None
    evening: Any = None  # an `evening.Evening`


Contacts = Callable[[], Mapping[Any, Contact]]


def stamp(at: Any) -> dt.datetime | None:
    """A moment kept in `alerted` as text → the moment; anything else → None."""
    try:
        got = dt.datetime.fromisoformat(at) if isinstance(at, str) else None
    except ValueError:
        return None
    return got if got and got.tzinfo else None


def _once(contacts: Contacts) -> Contacts:
    held: dict[str, Mapping[Any, Contact]] = {}

    def get() -> Mapping[Any, Contact]:
        if "c" not in held:
            held["c"] = contacts()
        return held["c"]

    return get


def whatsapp_ok(c: Contact | None) -> bool:
    return bool(c and c.phone and c.phone_ok)


def fallback_way(notes: Notes, c: Contact | None) -> tuple[str, ...]:
    """WhatsApp when switched on and the number confirmed, else email when switched on, else none."""
    if notes.whatsapp and whatsapp_ok(c):
        return ("whatsapp",)
    if notes.email and c and c.email:
        return ("email",)
    return ()


def morning_of(tasks: Iterable[Task], today: dt.date) -> Morning:
    """What the morning note says about one person's open tasks: counts, and the five that matter most: urgent first, then
    the longest late, then due today, then the soonest due, then those with no date."""
    open_ = [t for t in tasks if t.state != "done"]
    far = dt.date.max

    def rank(t: Task) -> tuple:
        return (
            not t.urgent,
            t.due_on is None or t.due_on >= today,
            t.due_on or far,
            t.title.lower(),
            str(t.id),
        )

    top = sorted(open_, key=rank)[:TOP]
    return Morning(
        late=sum(1 for t in open_ if t.due_on and t.due_on < today),
        today=sum(1 for t in open_ if t.due_on == today),
        urgent=sum(1 for t in open_ if t.urgent),
        titles=tuple(t.title for t in top),
    )


def _mine(tasks: Collection[Task], eligible: Collection[Any]) -> dict[Any, list[Task]]:
    mine: dict[Any, list[Task]] = defaultdict(list)
    for t in tasks:
        if t.state != "done" and t.owner_id in eligible:
            mine[t.owner_id].append(t)
    return mine


def plan_urgent(
    mine: Mapping[Any, list[Task]],
    pushable: Collection[Any],
    notes: Notes,
    now: dt.datetime,
    contacts: Contacts,
) -> list[Action]:
    """An urgent task: the push at once (recorded even when nothing can be sent, so the fallback's clock starts), then the
    fallback thirty minutes later if it was never seen."""
    out: list[Action] = []
    for owner, owned in mine.items():
        for t in (t for t in owned if t.urgent):
            pushed = stamp(t.alerted.get("push"))
            if pushed is None:
                out.append(
                    Action(
                        "urgent_push", owner, (t.id,), ("push",) if notes.push and owner in pushable else ()
                    )
                )
            elif "fallback" not in t.alerted and t.seen_at is None and now >= pushed + FALLBACK_AFTER:
                way = fallback_way(notes, contacts().get(owner)) if notes.whatsapp or notes.email else ()
                out.append(Action("urgent_fallback", owner, (t.id,), way))
    return out


def morning_ways(owner: Any, pushable: Collection[Any], notes: Notes, contacts: Contacts) -> tuple[str, ...]:
    """The ways the note goes to this person: push when they have a device, then those switched on that reach them."""
    via = ["push"] if notes.push and owner in pushable else []
    if notes.whatsapp or notes.email:
        c = contacts().get(owner)
        if notes.whatsapp and whatsapp_ok(c):
            via.append("whatsapp")
        if notes.email and c and c.email:
            via.append("email")
    return tuple(via)


def plan_morning(
    mine: Mapping[Any, list[Task]],
    pushable: Collection[Any],
    notes: Notes,
    today: dt.date,
    sent: Collection[Any],
    contacts: Contacts,
) -> list[Action]:
    out: list[Action] = []
    for owner, owned in mine.items():
        via = () if owner in sent else morning_ways(owner, pushable, notes, contacts)
        if via:
            out.append(Action("morning", owner, (), via, morning_of(owned, today)))
    return out


def plan_late(
    mine: Mapping[Any, list[Task]],
    pushable: Collection[Any],
    notes: Notes,
    today: dt.date,
    noting: Collection[Any],
) -> list[Action]:
    """One push a person for the tasks that fell late (grouped), or only the record when the note counts them."""
    out: list[Action] = []
    for owner, owned in mine.items():
        late = tuple(
            t.id
            for t in owned
            if t.due_on and 0 < (today - t.due_on).days <= LATE_DAYS and "late" not in t.alerted
        )
        if late:
            send = notes.push and owner in pushable and owner not in noting
            out.append(Action("late_push", owner, late, ("push",) if send else ()))
    return out


def plan(
    *,
    tasks: Collection[Task],
    eligible: Collection[Any],
    pushable: Collection[Any],
    notes: Notes,
    now: dt.datetime,
    zone: str,
    school_day: bool,
    morning_sent: Collection[Any],
    contacts: Contacts,
) -> list[Action]:
    """Everything due at `now` (timezone-aware) → actions, in the order to do them.

    `tasks`: the open tasks with an owner. `eligible`: the staff Work is open to (the pilot switch). `pushable`: the staff
    with a device. `school_day`: today is a school day. `morning_sent`: the staff whose note already went today.
    `contacts`: asked for, once, only when a way beyond push is needed (it reads personal details)."""
    local = now.astimezone(ZoneInfo(zone))
    today, clock = local.date(), local.time()
    contacts = _once(contacts)
    mine = _mine(tasks, eligible)
    out = plan_urgent(mine, pushable, notes, now, contacts)
    noting: list[Action] = []
    if school_day and MORNING_AT <= clock < MORNING_END:
        noting = plan_morning(mine, pushable, notes, today, morning_sent, contacts)
    out += noting
    if school_day and clock >= MORNING_AT:
        out += plan_late(mine, pushable, notes, today, {a.staff_id for a in noting})
    return out


# ------------------------------------------------------------------ chat


@dataclass(frozen=True)
class Message:
    id: Any
    thread_id: Any
    author_id: Any
    created_at: dt.datetime
    mentions: tuple[Any, ...] = ()
    kind: str = "text"
    withdrawn: bool = False


@dataclass(frozen=True)
class Thread:
    id: Any
    kind: str
    title: str | None = None
    members: tuple[Any, ...] = ()  # who is in it now
    muted: tuple[Any, ...] = ()  # who has it muted right now


@dataclass(frozen=True)
class ChatNudge:
    staff_id: Any
    message_id: Any
    thread_id: Any
    mentioned: bool


def plan_chat(
    messages: Iterable[Message],
    threads: Mapping[Any, Thread],
    eligible: Collection[Any],
    pushable: Collection[Any],
) -> list[ChatNudge]:
    """A push for each message to the other members of a direct chat or room and to everyone it mentions, once each; never
    the author, a member who muted the chat (unless it mentions them), a system line, a withdrawn message, someone Work is not open to or someone with no device."""
    out: list[ChatNudge] = []
    for m in messages:
        th = threads.get(m.thread_id)
        if th is None or m.kind == "system" or m.withdrawn:
            continue
        who: dict[Any, bool] = {}
        if th.kind in ("direct", "room"):
            who.update({s: False for s in th.members if s not in th.muted})
        who.update({s: True for s in m.mentions})
        for s, mentioned in who.items():
            if s != m.author_id and s in eligible and s in pushable:
                out.append(ChatNudge(s, m.id, m.thread_id, mentioned))
    return out


# ------------------------------------------------------------------ words


def fill(template: str, values: Mapping[str, Any]) -> str:
    """`{name}` replaced by its value; a field with no value stays as written, a brace in a value is left alone."""
    return re.sub(
        r"\{(\w+)\}", lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), template
    )


def one_line(text: str, limit: int = 600) -> str:
    """Meta takes no new line, tab or run of spaces in a template value."""
    s = re.sub(r"\s*[\r\n\t]+\s*", " · ", text.strip())
    return re.sub(r" {2,}", " ", s)[:limit]


def morning_values(m: Morning, link: str, bullets: bool = False) -> dict[str, Any]:
    titles = ("\n" if bullets else " · ").join(("- " if bullets else "") + t for t in m.titles)
    return {
        "late": m.late,
        "today": m.today,
        "urgent": m.urgent,
        "titles": titles or "nothing yet",
        "link": link,
    }
