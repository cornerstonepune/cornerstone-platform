"""The parent desk's doors.

- `POST /desk/requests` (ADR 0145 item 8): the WhatsApp desk posts what a parent sends here, with the engine's key.
  Only wiring: finding the parent and filing is `desk/requests.py`'s.
- `POST /desk/chatwoot` (ADR 0147 item 6): Chatwoot's webhook, signed by Chatwoot instead of the engine's key; routing
  is `desk/router.py`'s.
- `/desk/chats…` (ADR 0150 items 3-5, #1108): the educators' parent tickets page (SO-class-desk), with the engine's
  key. The website passes the caller's class labels (or `every` for the coordinator and head); who may see which chat,
  and what is said, is `desk/inbox.py`'s. Chatwoot is reached through `get_chat`, the one place the adapter is built.
  Nothing here logs a phone, a label list or a parent's words.
"""

import datetime as dt
import json
import logging
import os
import threading
import time
from collections.abc import Callable

import psycopg
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel

from engine.adapters.chatwoot import Chatwoot, ChatwootError
from engine.adapters.mail import Mail
from engine.api.deps import get_conn, require_engine_key
from engine.api.idempotency import InProgress, run_idempotent
from engine.core import db
from engine.desk import escalate, inbox, requests, router, tickets

log = logging.getLogger("engine.desk")
keyed = APIRouter(prefix="/desk", dependencies=[Depends(require_engine_key)])
hook = APIRouter(prefix="/desk")  # no engine key: Chatwoot cannot send it; it signs each call instead

NOT_SET_UP = "The WhatsApp desk is not set up yet."  # 503: Chatwoot.from_env() raised ("… is not set")
NOT_ANSWERING = (
    "The school's WhatsApp desk is not answering. Nothing was sent."  # 502: any other ChatwootError
)
NOT_YOURS = "This ticket is not from a class you teach today: nothing is shown."  # 404: inbox.NotYours
NOT_EVERY = "Only the coordinator or the head puts a chat in a class."  # 403: PermissionError


class Outside(BaseModel):
    kind: str
    phone: str
    text: str
    child: str | None = None
    first_day: dt.date | None = None
    last_day: dt.date | None = None


@keyed.post("/requests")
def file_request(body: Outside, conn=Depends(get_conn, scope="function")) -> dict:
    """→ {"id": <the new request's id as text>}. The school is the one `db.tenant_slug()` names. `requests.file_from_outside`
    raising LookupError → 404 "Not a parent's number: nothing was filed."; ValueError → 422 with its words and
    ": nothing was filed."."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        made = requests.file_from_outside(
            conn,
            tenant,
            kind=body.kind,
            phone=body.phone,
            text=body.text,
            child=body.child,
            first_day=body.first_day,
            last_day=body.last_day,
        )
    except LookupError as no:
        raise HTTPException(status_code=404, detail="Not a parent's number: nothing was filed.") from no
    except ValueError as no:
        raise HTTPException(status_code=422, detail=f"{no}: nothing was filed.") from no
    return {"id": str(made)}


def get_chat() -> Chatwoot:
    """The Chatwoot adapter, `Chatwoot.from_env()`; its ChatwootError → 503 NOT_SET_UP. Tests override this."""
    try:
        return Chatwoot.from_env()
    except ChatwootError:
        raise HTTPException(status_code=503, detail=NOT_SET_UP) from None


CHILDREN = "select first_name from pii.desk_children(%s, %s, %s)"  # the logged door (ADR 0150 item 7)


def first_names(conn: db.Conn, tenant: db.Id, phone: str, labels: list[str] | None) -> list[str]:
    """The first names `pii.desk_children` gives for the parent whose ten-digit phone is `phone`, in its order.

    The classes are found here, by label: the tenant's `school_class` rows whose `router.class_label(grade_code,
    section)` is one of `labels` (several years may share a label: all their ids are passed; the door keeps only the
    class each child sits in today). `labels` None → every `school_class` id of the tenant. No class found (or
    `labels` == []) → [] with no call of the door. Never logs or returns the phone."""
    rows = conn.execute(
        "select id, grade_code, section from school_class where tenant_id = %s", (tenant,)
    ).fetchall()
    ids = [
        r["id"] for r in rows if labels is None or router.class_label(r["grade_code"], r["section"]) in labels
    ]
    if not ids:
        return []
    return [r["first_name"] for r in conn.execute(CHILDREN, (tenant, phone, ids)).fetchall()]


def get_kids() -> inbox.Kids | None:
    """The child's-first-name door for one request: DATABASE_URL unset or empty → None (no child is named; the page
    still works). Else `lambda phone, labels: …`, which opens a connection (`db.connect()`) only for that one call of
    the door, for the school `db.tenant_slug()` names, and commits what the door logs. The database not answering or
    the school not found → [] (no `child`, the rest of the inbox unharmed); nothing is logged, so no phone or words.
    Tests override this."""
    if not os.environ.get("DATABASE_URL"):
        return None

    def kids(phone: str, labels: list[str] | None) -> list[str]:
        try:
            with db.connect() as conn:
                tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
                return first_names(conn, tenant, phone, labels)
        except (psycopg.Error, LookupError):
            return []

    return kids


def _run[T](work: Callable[[], T]) -> T:
    """Run one desk action, mapping the inbox's refusals to their fixed sentences (never a phone or words)."""
    try:
        return work()
    except inbox.NotYours:
        raise HTTPException(status_code=404, detail=NOT_YOURS) from None
    except PermissionError:
        raise HTTPException(status_code=403, detail=NOT_EVERY) from None
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from None
    except ChatwootError:
        raise HTTPException(status_code=502, detail=NOT_ANSWERING) from None


def _split(labels: str) -> list[str]:
    return [x.strip() for x in labels.split(",") if x.strip()]


class Whose(BaseModel):
    labels: list[str] = []  # the caller's class labels, from pii.my_ticket_classes()
    every: bool = False  # the coordinator or the head: every chat of the school's inbox


class Answer(Whose):
    text: str
    note: bool = False  # True: a note for staff only, never sent
    signer: str  # e.g. "Asha (K2 F educator)", the answer's first line


class Closing(Whose):
    signer: str = ""  # who is closing (a name as signed): the ticket's story says so; blank → "desk"


class PutInClass(BaseModel):
    every: bool = False
    label: str  # class-<grade>-<section>


# Every /desk/chats route: inbox.NotYours → 404 NOT_YOURS; PermissionError → 403 NOT_EVERY; ValueError → 422 with its
# words; ChatwootError → 502 NOT_ANSWERING. `labels` in a query is one comma-separated string (empty parts dropped).


@keyed.get("/chats")
def list_chats(
    labels: str = "",
    every: bool = False,
    show: str = "waiting",
    chat=Depends(get_chat),
    kids=Depends(get_kids),
) -> list[dict]:
    """→ `inbox.queue(...)`."""
    return _run(lambda: inbox.queue(chat, labels=_split(labels), every=every, show=show, kids=kids))


@keyed.get("/parent-chats")
def parent_chats(phone: str = "", chat=Depends(get_chat)) -> list[dict]:
    """→ `inbox.parent_chats(chat, phone)`: the parent's own WhatsApp chats, without staff notes (ADR 0191). Not ten digits → 422."""
    return _run(lambda: inbox.parent_chats(chat, phone))


@keyed.get("/chats/{conversation}")
def one_chat(
    conversation: int, labels: str = "", every: bool = False, chat=Depends(get_chat), kids=Depends(get_kids)
) -> dict:
    """→ `inbox.ticket(...)`."""
    return _run(lambda: inbox.ticket(chat, conversation, labels=_split(labels), every=every, kids=kids))


def get_desk_conn():
    """A connection for the ticket's story (ADR 0233 item 6), committed as the route returns; None when DATABASE_URL is
    unset (nothing to record). Tests override this."""
    if not os.environ.get("DATABASE_URL"):
        yield None
        return
    yield from get_conn()


def _story(conn, work: Callable[[db.Conn, db.Id], object]) -> None:
    """Records something on the chat's ticket after the desk's own work is done. A failure here must never undo an answer
    that was already sent to a parent, so it is said on the log (no words, no ids) and the route goes on."""
    if conn is None:
        return
    try:
        with conn.transaction():
            work(conn, db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"])
    except (psycopg.Error, LookupError):
        log.warning("a ticket's story was not recorded")


@keyed.post("/chats/{conversation}/answer")
def answer_chat(
    conversation: int, body: Answer, chat=Depends(get_chat), conn=Depends(get_desk_conn, scope="function")
) -> dict:
    """→ `inbox.answer(..., as_note=body.note, env=os.environ)`: {"as", "why"}. An answer, sent or kept as a note because
    sending is off, is 'replied' on the chat's ticket; "Save as note" (body.note) records nothing (ADR 0233 item 6)."""
    done = _run(
        lambda: inbox.answer(
            chat,
            conversation,
            body.text,
            labels=body.labels,
            every=body.every,
            as_note=body.note,
            signer=body.signer,
            env=os.environ,
        )
    )
    if not body.note:
        _story(conn, lambda c, t: tickets.replied(c, t, conversation, body.signer.strip()))
    return done


@keyed.post("/chats/{conversation}/close")
def close_chat(
    conversation: int, body: Closing, chat=Depends(get_chat), conn=Depends(get_desk_conn, scope="function")
) -> dict:
    """`inbox.close(...)` → {"id": conversation, "state": "answered"}; the chat's ticket is 'resolved'."""
    _run(lambda: inbox.close(chat, conversation, labels=body.labels, every=body.every))
    _story(conn, lambda c, t: tickets.resolved(c, t, conversation, body.signer.strip() or "desk"))
    return {"id": conversation, "state": "answered"}


@keyed.post("/chats/{conversation}/class")
def put_chat_in_class(
    conversation: int, body: PutInClass, chat=Depends(get_chat), conn=Depends(get_desk_conn, scope="function")
) -> dict:
    """`inbox.put_in_class(...)` → {"id": conversation, "labels": the chat's class labels now}; its open ticket follows."""
    got = _run(lambda: inbox.put_in_class(chat, conversation, body.label, every=body.every))
    _story(conn, lambda c, t: tickets.set_class(c, t, conversation, body.label))
    return {"id": conversation, "labels": inbox.classes(got)}


def _message_created(conn, chat: Chatwoot, event: dict) -> dict:
    """A parent's own message (incoming, not a staff note) → {"ticket": "opened" | "parent_wrote" | "reopened"}, once per
    Chatwoot message id (a retry gets the first answer and records nothing again); any other message →
    {"routed": "ignored"}. The ticket's rules are `desk/tickets.py`'s."""
    ids = tickets.message(event)
    if ids is None:
        return {"routed": "ignored"}
    message_id, conversation = ids
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        result, _ = run_idempotent(
            conn,
            tenant,
            tickets.FLOW,
            str(message_id),
            {"conversation": conversation},
            lambda: {
                "ticket": tickets.parent_wrote(
                    conn,
                    tenant,
                    chat,
                    conversation,
                    is_parent=tickets.known(conn, tenant, tickets.sender_phone(event)),
                )
            },
        )
    except InProgress:
        raise HTTPException(status_code=409, detail="this message is being recorded") from None
    except ChatwootError:
        raise HTTPException(status_code=502, detail=NOT_ANSWERING) from None
    return result


async def raw_body(request: Request) -> bytes:
    """The body exactly as sent: the signature is over these bytes, not over parsed JSON."""
    return await request.body()


@hook.post("/chatwoot", include_in_schema=False)  # Chatwoot calls it, never the website
def chatwoot_event(
    body: bytes = Depends(raw_body),
    x_chatwoot_signature: str | None = Header(None),
    x_chatwoot_timestamp: str | None = Header(None),
    conn=Depends(get_conn, scope="function"),
    chat: Chatwoot = Depends(get_chat),
) -> dict:
    """One Chatwoot event → {"routed": "class" | "office" | "unknown" | "ignored"}. Nothing else is answered: no name,
    no phone.

    1. `os.environ.get(router.SECRET_ENV)` unset or empty → 500 "CHATWOOT_WEBHOOK_SECRET is not configured" (refuse
       every call, never accept one); `router.signed(secret, x_chatwoot_timestamp, body, x_chatwoot_signature,
       time.time())` False → 401 "not signed by the school's Chatwoot". Both before anything is read or written.
    2. `json.loads(body)`; not a dict, or `event` != "conversation_created", or `id` not an int → {"routed": "ignored"}.
    3. The school is the one `db.tenant_slug()` names. Routed ONCE per conversation (ADR 0164 item 2):
       `idempotency.run_idempotent(conn, tenant, router.ROUTE_FLOW, str(conversation), {"conversation": conversation},
       lambda: {"routed": router.route(conn, tenant, chat, conversation, router.phone_of(event), dict(os.environ))})`
       → its result. A second call for the same conversation returns the first call's result and calls nothing;
       `idempotency.InProgress` → 409 "this chat is being routed". The stored request holds the conversation id only."""
    secret = os.environ.get(
        router.SECRET_ENV
    )  # (ADR 0233 item 5: `message_created` is the ticket's, `_message_created`)
    if not secret:
        raise HTTPException(status_code=500, detail="CHATWOOT_WEBHOOK_SECRET is not configured")
    if not router.signed(secret, x_chatwoot_timestamp, body, x_chatwoot_signature, time.time()):
        raise HTTPException(status_code=401, detail="not signed by the school's Chatwoot")
    try:
        event = json.loads(body)
    except ValueError:
        return {"routed": "ignored"}
    if isinstance(event, dict) and event.get("event") == "message_created":
        return _message_created(conn, chat, event)
    conversation = event.get("id") if isinstance(event, dict) else None
    if (
        not isinstance(event, dict)
        or event.get("event") != "conversation_created"
        or not isinstance(conversation, int)
        or isinstance(conversation, bool)
    ):
        return {"routed": "ignored"}
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        result, _ = run_idempotent(
            conn,
            tenant,
            router.ROUTE_FLOW,
            str(conversation),
            {"conversation": conversation},
            lambda: {
                "routed": router.route(
                    conn, tenant, chat, conversation, router.phone_of(event), dict(os.environ)
                )
            },
        )
    except InProgress:
        raise HTTPException(status_code=409, detail="this chat is being routed") from None
    return result


TICK_EVERY_S = 60  # the escalation tick's rhythm (ADR 0233 item 8)
TICK_LOCK = 2320001  # pg_try_advisory_lock key: one engine's tick at a time, whichever process runs it


def tick_once(
    now: dt.datetime | None = None, mail: escalate.Mail | None = None, url: str | None = None
) -> dict[str, int] | None:
    """One escalation tick for the engine's school (`escalate.tick`), on a connection of its own, committed. Another
    process holding the lock (a second engine, `engine desk tick` by hand) → None and nothing done."""
    with db.connect(url) as conn:
        if not db.one(conn, "select pg_try_advisory_lock(%s) as ok", (TICK_LOCK,))["ok"]:
            return None
        try:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            done = escalate.tick(
                conn, tenant, now or tickets.utc_now(), mail or Mail.from_env(), escalate.site_url(os.environ)
            )
            conn.commit()
            return done
        finally:
            conn.rollback()
            conn.execute("select pg_advisory_unlock(%s)", (TICK_LOCK,))
            conn.commit()


ADOPT_EVERY = 60  # ticks between two adoptions of waiting chats with no ticket (an hour at TICK_EVERY_S = 60)


def adopt_once(inbox: tickets.Inbox | None = None, url: str | None = None) -> int | None:
    """Waiting chats with no ticket get one (`tickets.adopt`, ADR 0236), on a connection of its own, committed → how
    many; None when Chatwoot is not set up or another process holds the tick's lock."""
    if inbox is None:
        try:
            inbox = Chatwoot.from_env()
        except ChatwootError:
            return None
    listed = inbox.chats(None, "open")  # fetched before any connection: no transaction waits on Chatwoot
    with db.connect(url) as conn:
        if not db.one(conn, "select pg_try_advisory_lock(%s) as ok", (TICK_LOCK,))["ok"]:
            return None
        try:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            made = tickets.adopt(conn, tenant, inbox, listed=listed)
            conn.commit()
            return made
        finally:
            conn.rollback()
            conn.execute("select pg_advisory_unlock(%s)", (TICK_LOCK,))
            conn.commit()


def start_ticker() -> Callable[[], None] | None:
    """Starts the one background thread that runs `tick_once` every TICK_EVERY_S seconds → the function that stops it, or
    None when no thread is started: the standby a deploy starts beside a serving engine (ENGINE_STANDBY), no DATABASE_URL,
    a test running (pytest sets PYTEST_CURRENT_TEST, and a thread ticking in a test database is nobody's wish) or
    TICKET_TICK=off. A failed tick is said on the log by its kind only and the next one tries again."""
    off = os.getenv("TICKET_TICK", "").strip().lower() == "off"
    if (
        os.getenv("ENGINE_STANDBY")
        or not os.getenv("DATABASE_URL")
        or os.getenv("PYTEST_CURRENT_TEST")
        or off
    ):
        return None
    stop = threading.Event()

    def loop() -> None:
        n = 0
        while not stop.wait(TICK_EVERY_S):
            if n % ADOPT_EVERY == 0:  # the first minute, then hourly: a chat waiting with no ticket gets one
                try:
                    adopt_once()
                except Exception as no:
                    log.warning("adopting waiting chats failed (%s)", type(no).__name__)
            n += 1
            try:
                tick_once()
            except Exception as no:  # the thread must outlive one bad minute
                log.warning("the ticket tick failed (%s)", type(no).__name__)

    threading.Thread(target=loop, name="ticket-tick", daemon=True).start()
    return stop.set
