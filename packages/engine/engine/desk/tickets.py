"""The tickets' story (ADR 0233 items 5-6): a parent's message opens a ticket, a reply and a close are recorded on it.

A ticket is a row (`ticket`) with an append-only story (`ticket_event`); it holds no name, no phone and no words, only a
Chatwoot conversation number (or a form's request id), the class label, a type, a level and times. This module is the
engine's one writer of it for a WhatsApp chat (a form's ticket is opened and closed by the database, with the request).

- `parent_wrote`: Chatwoot's `message_created` for a parent's message. No open ticket → one is opened (type from the chat's
  topic label, level from the type else `tickets.default_level`, class from the chat's class label). An open ticket →
  'parent_wrote' only; if the school had already replied, the parent is waiting again, so the reply clock starts again
  (`replied_at` cleared, a new `reply_due`). A ticket resolved less than REOPEN_DAYS days ago → 'reopened': open again, one
  level higher (never above 4), a new `reply_due`.
  A number that is no parent's (`known` False: an enquiry from a family not yet at the school) and a chat with no topic
  label opens as type `admissions` (ADR 0236), the office's, at that type's level.
  The words sort it too (ADR 0263, desk/classify.py): a more serious (or a fee) type than the label's opens, retypes or
  raises it, also on a reopen ('typed', 'level_up'); words are only matched, never kept.
- `adopt`: a chat waiting on the school with no ticket (one from before tickets, or one whose message the webhook missed)
  gets one, opened at the parent's message time, so no waiting chat sits outside the levels and deadlines.
- `replied`, `resolved`: the desk's Answer and Close (inbox.answer and inbox.close, ADR 0150).
- `price_open`: the deadline of every open ticket that has none (a form's, or one whose level just changed) is worked out
  by the clock (engine/desk/clock.py) from when the parent started waiting.

Chatwoot is reached only through the `chat` passed in. Nothing here logs a name, a phone or a parent's words.
"""

import datetime as dt
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from engine.core import db, settings
from engine.desk import classify, clock, router

REOPEN_DAYS = 3  # a chat resolved this recently is opened again, a level higher, not a new ticket
FLOW = "ticket_message"  # flow_run's flow for recording one Chatwoot message once; key: the message id
CLASS = "class-"  # a class label, as the router writes it
ENGINE = "engine"  # the actor of what the engine itself records
NEWCOMER = "admissions"  # the type of a chat from a number that is no parent's (ADR 0236)


class Chat(Protocol):
    """What the ticket story needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has it)."""

    def labels(self, conversation: int) -> list[str]: ...


def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def default_level(conn: db.Conn, tenant: db.Id) -> int:
    """The setting `tickets.default_level` (1-4); missing or out of range → 2."""
    raw = settings.config(conn, "tickets.default_level", 2, tenant)
    return raw if isinstance(raw, int) and not isinstance(raw, bool) and 1 <= raw <= 4 else 2


def closed_days(conn: db.Conn, tenant: db.Id, since: dt.date) -> set[dt.date]:
    """The days from `since` the school is shut: a `school_day` marked holiday on every one of its campuses."""
    rows = conn.execute(
        "select on_date from school_day where tenant_id = %s and kind = 'holiday' and on_date >= %s"
        " group by on_date having count(*) = (select count(*) from campus where tenant_id = %s)",
        (tenant, since, tenant),
    ).fetchall()
    return {r["on_date"] for r in rows}


def zone(conn: db.Conn, tenant: db.Id) -> str:
    """The school's own clock, the setting `school.time_zone`; a database without it is an error, never a guess."""
    name = settings.config(conn, "school.time_zone", None, tenant)
    if not isinstance(name, str) or not name:
        raise settings.MissingSetting(
            "this database has no school.time_zone setting: run the migrations and `engine load`"
        )
    return name


def price(conn: db.Conn, tenant: db.Id, level: int, start: dt.datetime) -> dt.datetime:
    """When a reply to a wait that began at `start` is due, at this school's `level`: its minutes on its clock
    (`ticket_level`), counted by `clock.due` with the setting `tickets.school_hours` and the school's holidays."""
    row = db.one(
        conn,
        "select reply_minutes, clock from ticket_level where tenant_id = %s and level = %s",
        (tenant, level),
    )
    hours = settings.config(conn, "tickets.school_hours", None, tenant)
    here = zone(conn, tenant)
    shut = closed_days(conn, tenant, start.astimezone(ZoneInfo(here)).date())
    return clock.due(start, row["reply_minutes"], row["clock"], hours, shut, here)


def event(
    conn: db.Conn,
    tenant: db.Id,
    ticket: db.Id,
    kind: str,
    actor: str,
    *,
    note: str | None = None,
    step: int | None = None,
    sent_to: int = 0,
    level: int | None = None,
    due: dt.datetime | None = None,
    at: dt.datetime | None = None,
) -> None:
    """One line of a ticket's story. `level`: the ticket's level after this line, for a line that sets it ('opened',
    'reopened'). `due`: for an 'escalated' line, the deadline its step counts from; a step already recorded for that
    deadline is left alone (the table's unique index)."""
    conn.execute(
        "insert into ticket_event (tenant_id, ticket_id, kind, actor, note, step, sent_to, level, due, at)"
        " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, coalesce(%s, clock_timestamp())) on conflict do nothing",
        (tenant, ticket, kind, actor, note, step, sent_to, level, due, at),
    )


def wait_start(conn: db.Conn, ticket: db.Id) -> dt.datetime:
    """When the parent began waiting on this ticket: the first 'opened', 'reopened' or 'parent_wrote' after the last
    'replied' (or the first of them when nobody replied yet); the ticket's `opened_at` when its story has none."""
    row = db.one(
        conn,
        "select coalesce(min(e.at), t.opened_at) as at from ticket t"
        " left join ticket_event e on e.ticket_id = t.id and e.kind in ('opened', 'reopened', 'parent_wrote')"
        "   and e.at > coalesce((select max(r.at) from ticket_event r where r.ticket_id = t.id"
        "                        and r.kind = 'replied'), '-infinity')"
        " where t.id = %s group by t.opened_at",
        (ticket,),
    )
    return row["at"]


def price_open(conn: db.Conn, tenant: db.Id) -> int:
    """Gives every open ticket still waiting for a reply and holding no deadline its `reply_due` → how many."""
    todo = conn.execute(
        "select id, level from ticket where tenant_id = %s and state = 'open' and replied_at is null"
        " and reply_due is null",
        (tenant,),
    ).fetchall()
    for t in todo:
        conn.execute(
            "update ticket set reply_due = %s, updated_at = now() where id = %s",
            (price(conn, tenant, t["level"], wait_start(conn, t["id"])), t["id"]),
        )
    return len(todo)


def _classes(labels: list[str]) -> str | None:
    return next((x for x in labels if x.startswith(CLASS) and len(x) > len(CLASS)), None)


def known(conn: db.Conn, tenant: db.Id, raw_phone: str | None) -> bool | None:
    """Is this number a parent's? None when there is no number to ask about (the event did not carry one)."""
    phone = router.ten_digits(raw_phone)
    if phone is None:
        return None
    return db.one(conn, "select pii.parent_by_phone(%s, %s) as id", (tenant, phone))["id"] is not None


def _open_one(
    conn: db.Conn,
    tenant: db.Id,
    chat: Chat,
    conversation: int,
    now: dt.datetime,
    is_parent: bool | None = None,
    labels: list[str] | None = None,
    noted: dt.datetime | None = None,
    words: str | None = None,
) -> bool:
    """Opens a ticket for the chat → True; False when one is already open (a second message at the same moment). `now` is
    when the parent wrote (the ticket's opening and deadline); `noted`, when the engine saw it (its 'opened' line, which
    the auto-close counts quiet days from), default `now`."""
    labels = chat.labels(conversation) if labels is None else labels
    wanted = list(labels) + ([NEWCOMER] if is_parent is False else [])
    row = conn.execute(
        "select code, level from ticket_type where tenant_id = %s and active and code = any (%s)"
        " order by (code = %s), ord limit 1",
        (tenant, wanted, NEWCOMER),
    ).fetchone()
    said = classify.classify(conn, tenant, words) if is_parent is not False else None
    if said and (row is None or said.level > row["level"]):
        row = {"code": said.code, "level": said.level}
    level = row["level"] if row else default_level(conn, tenant)
    if row and row["code"] == NEWCOMER:
        # a number that is no family's may still be a parent on another phone: never below the school's usual level
        level = max(level, default_level(conn, tenant))
    made = conn.execute(
        "insert into ticket (tenant_id, source, conversation, class_label, type_code, level, opened_at, reply_due)"
        " values (%s, 'whatsapp', %s, %s, %s, %s, %s, %s)"
        " on conflict (tenant_id, conversation) where state = 'open' and conversation is not null do nothing"
        " returning id",
        (
            tenant,
            conversation,
            _classes(labels),
            row["code"] if row else None,
            level,
            now,
            price(conn, tenant, level, now),
        ),
    ).fetchone()
    if made is None:
        return False
    event(conn, tenant, made["id"], "opened", ENGINE, level=level, at=noted or now)
    return True


def parent_wrote(
    conn: db.Conn,
    tenant: db.Id,
    chat: Chat,
    conversation: int,
    now: dt.datetime | None = None,
    is_parent: bool | None = None,
    words: str | None = None,
) -> str:
    """A parent's message in this chat → "opened", "parent_wrote", "raised" (the words changed its type)
    or "reopened" (see the module's words). `is_parent`:
    `known(...)` of the sender's number, used only when a ticket is opened. `words`: the message, only to sort it."""
    now = now or utc_now()
    open_one = conn.execute(
        "select t.id, t.level, t.class_label, t.replied_at, t.type_code, ty.level as type_level from ticket t"
        " left join ticket_type ty on ty.tenant_id = t.tenant_id and ty.code = t.type_code"
        " where t.tenant_id = %s and t.conversation = %s and t.state = 'open' for update of t",
        (tenant, conversation),
    ).fetchone()
    if open_one:
        event(conn, tenant, open_one["id"], "parent_wrote", ENGINE, at=now)
        if open_one["replied_at"] is not None:  # the school had answered; the parent is waiting again
            conn.execute(
                "update ticket set replied_at = null, reply_due = %s, updated_at = now() where id = %s",
                (price(conn, tenant, open_one["level"], now), open_one["id"]),
            )
        raised = _raise_by_words(conn, tenant, open_one, words, now)  # after: its deadline is the new level's
        if open_one["class_label"] is None:  # the router may have labelled the chat since the ticket opened
            label = _classes(chat.labels(conversation))
            if label:
                conn.execute(
                    "update ticket set class_label = %s, updated_at = now() where id = %s",
                    (label, open_one["id"]),
                )
        return "raised" if raised else "parent_wrote"
    again = conn.execute(
        "select t.id, t.level, t.type_code, ty.level as type_level from ticket t left join ticket_type ty"
        " on ty.tenant_id = t.tenant_id and ty.code = t.type_code where t.tenant_id = %s and t.conversation = %s"
        " and t.state = 'resolved' and t.resolved_at > %s order by t.resolved_at desc limit 1 for update of t",
        (tenant, conversation, now - dt.timedelta(days=REOPEN_DAYS)),
    ).fetchone()
    if again:
        level = min(4, again["level"] + 1)
        conn.execute(
            "update ticket set state = 'open', resolved_at = null, replied_at = null, level = %s, reply_due = %s,"
            " updated_at = now() where id = %s",
            (level, price(conn, tenant, level, now), again["id"]),
        )
        event(conn, tenant, again["id"], "reopened", ENGINE, level=level, at=now)
        _raise_by_words(conn, tenant, {**again, "level": level}, words, now)
        return "reopened"
    if _open_one(conn, tenant, chat, conversation, now, is_parent, words=words):
        return "opened"
    return parent_wrote(conn, tenant, chat, conversation, now, words=words)  # opened a moment ago


def _raise_by_words(
    conn: db.Conn, tenant: db.Id, t: dict[str, Any], words: str | None, now: dt.datetime
) -> bool:
    """Words of a more serious (or a fee) type retype the ticket, and raise its level if higher, due by the new price
    or the old deadline, the sooner (late stays late) → True when the type changed, so its new people are alerted."""
    said = classify.classify(conn, tenant, words)
    if said is None or said.code == t["type_code"]:
        return False
    if t["type_code"] is not None and said.level <= (t["type_level"] or 0) and not said.private:
        return False
    conn.execute("update ticket set type_code = %s, updated_at = now() where id = %s", (said.code, t["id"]))
    up = said.level > t["level"]
    event(conn, tenant, t["id"], "typed", ENGINE, note=said.code, level=said.level if up else None, at=now)
    if up:
        conn.execute(
            "update ticket set level = %s, replied_at = null, reply_due = least(reply_due, %s), updated_at = now()"
            " where id = %s",
            (said.level, price(conn, tenant, said.level, now), t["id"]),
        )
        event(conn, tenant, t["id"], "level_up", ENGINE, note="type " + said.code, level=said.level, at=now)
    return True


class Inbox(Chat, Protocol):
    def chats(self, label: str | None, status: str) -> list[dict]: ...


def adopt(
    conn: db.Conn,
    tenant: db.Id,
    chat: Inbox,
    now: dt.datetime | None = None,
    listed: list[dict[str, Any]] | None = None,
) -> int:
    """Every open chat whose last message is the parent's (not a note, not the school's) and that has no open ticket,
    nor one resolved after that message, gets a ticket opened at that message's time → how many. The type comes from the
    chat's labels, or `admissions` when its number is no parent's; the deadline is priced from the message, so a chat
    that has waited long is late at once. Its 'opened' line is written now, so the auto-close counts quiet days from
    the adoption, not from the old message. `listed`: the open chats, already fetched (so no transaction waits on
    Chatwoot)."""
    now = now or utc_now()
    made = 0
    for c in chat.chats(None, "open") if listed is None else listed:
        m = c.get("last_non_activity_message") or {}
        if m.get("private") or m.get("message_type") not in (0, "incoming"):
            continue  # the school spoke last, or the last line is a note: nobody is waiting (inbox._said is the page's view)
        at = m.get("created_at") or c.get("timestamp")
        cid = c.get("id")
        if not isinstance(cid, int) or not isinstance(at, int | float):
            continue
        since = min(dt.datetime.fromtimestamp(at, dt.UTC), now)
        had = conn.execute(
            "select 1 from ticket where tenant_id = %s and conversation = %s"
            " and (state = 'open' or resolved_at >= %s) limit 1",
            (tenant, cid, since),
        ).fetchone()
        if had:
            continue
        phone = ((c.get("meta") or {}).get("sender") or {}).get("phone_number")
        if _open_one(
            conn,
            tenant,
            chat,
            cid,
            since,
            known(conn, tenant, phone),
            labels=list(c.get("labels") or []),
            noted=now,
        ):
            made += 1
    return made


def sender_phone(event_body: dict[str, Any]) -> str | None:
    """The parent's number in a `message_created` event: `sender.phone_number`, else the conversation's
    `meta.sender.phone_number`, else its `contact_inbox.source_id` (a WhatsApp chat's is the number); None when none."""

    def part(d: Any, key: str) -> dict[str, Any]:
        v = d.get(key) if isinstance(d, dict) else None
        return v if isinstance(v, dict) else {}

    sender = part(event_body, "sender")
    conv = part(event_body, "conversation")
    meta = part(part(conv, "meta"), "sender")
    inbox = part(conv, "contact_inbox")
    return sender.get("phone_number") or meta.get("phone_number") or inbox.get("source_id") or None


def replied(
    conn: db.Conn, tenant: db.Id, conversation: int, actor: str, now: dt.datetime | None = None
) -> bool:
    """The desk's Answer, sent or kept as a note because sending is off (not 'Save as note'): 'replied' on the chat's
    open ticket, and `replied_at` set if it was not → whether there was a ticket."""
    now = now or utc_now()
    row = conn.execute(
        "update ticket set replied_at = coalesce(replied_at, %s), updated_at = now()"
        " where tenant_id = %s and conversation = %s and state = 'open' returning id",
        (now, tenant, conversation),
    ).fetchone()
    if row:
        event(conn, tenant, row["id"], "replied", actor, at=now)
    return row is not None


def resolved(
    conn: db.Conn, tenant: db.Id, conversation: int, actor: str, now: dt.datetime | None = None
) -> bool:
    """The desk's Close: the chat's open ticket is resolved → whether there was one."""
    now = now or utc_now()
    row = conn.execute(
        "update ticket set state = 'resolved', resolved_at = %s, updated_at = now()"
        " where tenant_id = %s and conversation = %s and state = 'open' returning id",
        (now, tenant, conversation),
    ).fetchone()
    if row:
        event(conn, tenant, row["id"], "resolved", actor, at=now)
    return row is not None


def set_class(conn: db.Conn, tenant: db.Id, conversation: int, label: str) -> None:
    """The chat was put in a class (inbox.put_in_class): its open ticket follows."""
    conn.execute(
        "update ticket set class_label = %s, updated_at = now() where tenant_id = %s and conversation = %s"
        " and state = 'open'",
        (label, tenant, conversation),
    )


def message(event_body: dict[str, Any]) -> tuple[int, int] | None:
    """(message id, conversation id) of a Chatwoot `message_created` that is a parent's own words (incoming, not a staff
    note), else None. The webhook says `message_type` as the word "incoming" (the API as 0): both are taken. A body with
    no integer message id or conversation id is None, never an error."""
    conv = event_body.get("conversation")
    mid = event_body.get("id")
    cid = conv.get("id") if isinstance(conv, dict) else None
    ids_ok = all(isinstance(x, int) and not isinstance(x, bool) for x in (mid, cid))
    incoming = event_body.get("message_type") in (0, "incoming")
    if not ids_ok or not incoming or event_body.get("private"):
        return None
    assert isinstance(mid, int) and isinstance(cid, int)
    return mid, cid
