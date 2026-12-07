"""The relay (ADR 0147 items 4, 6, 12): each request a parent sent from their page (`pii.parent_request`, channel
'page') is posted into that parent's Chatwoot chat as a PRIVATE NOTE, and the chat recorded in `parent_request_chat`,
so the desk sees it where it answers. Run by `engine desk relay` (n8n or cron will trigger it; nothing runs it yet).

A private note is seen only by the school's agents, never by the parent, so the relay needs no send switch (ADR 0147
item 8 holds: nothing here reaches a parent). Chatwoot is reached only through the `chat` passed in
(engine/adapters/chatwoot.py's `Chatwoot`, built by the command line); the desk wing never imports an adapter. Nothing
here prints or logs a name, a phone or a parent's words.

A note about one child never lands in a chat labelled with another class (ADR 0147 item 13): before posting, a chat
whose class labels are not exactly the form's child's class loses its class labels, so it falls to the office. The
child's name and class are read only through `pii.relay_request`, one request at a time and only for a request being
posted, and that door logs the child named (ADR 0164 item 4); the waiting list comes from `pii.relay_waiting` (ids and
phones, no child). The engine's role (app_engine) has no grant on `pii.child`, so no other read of a `pii` table
belongs here.
"""

from collections.abc import Callable
from typing import Any, Protocol

import psycopg

from engine.core import db
from engine.desk.check import CHAT_SINCE  # noqa: F401  (`waiting` counts from it)
from engine.desk.router import class_label  # noqa: F401  (`relay` labels by it)

KIND_WORDS = {"absence": "Absence", "concern": "Concern", "grievance": "Grievance"}


class Chat(Protocol):
    """What the relay needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has these)."""

    def find_conversation(self, phone: str) -> int | None: ...
    def send(self, conversation: int, text: str, *, private: bool) -> None: ...
    def labels(self, conversation: int) -> list[str]: ...
    def set_labels(self, conversation: int, labels: list[str]) -> None: ...  # overwrites the whole list


def waiting(conn: db.Conn, tenant: db.Id) -> list[dict[str, Any]]:
    """The school's requests still to post, oldest first: exactly the rows of
    `select id, phone from pii.relay_waiting(%s, %s::timestamptz)` with (tenant, CHAT_SINCE). Each row: id, phone (may
    be null). No child, no name, nothing logged (ADR 0164 item 4): a request whose parent has no chat yet is read every
    run without naming anyone."""
    return conn.execute(
        "select id, phone from pii.relay_waiting(%s, %s::timestamptz)", (tenant, CHAT_SINCE)
    ).fetchall()


def details(conn: db.Conn, tenant: db.Id, request: db.Id) -> dict[str, Any]:
    """One of the school's requests' note fields, read only when it is about to be posted: the one row of
    `select * from pii.relay_request(%s, %s)` with (tenant, request): id, kind, body, absent_from, absent_to,
    child_first_name, grade_code, section (each of the last three null when the request names no child; the last two
    null when the child is in no class). No row (another school's request, or none) → LookupError("request not
    found"). The door logs the child it names (`relay_request`); this reads nothing else (ADR 0164 items 4, 11)."""
    row = conn.execute("select * from pii.relay_request(%s, %s)", (tenant, request)).fetchone()
    if row is None:
        raise LookupError("request not found")
    return row


def note_for(row: dict[str, Any]) -> str:
    """The private note: first line "From the parent's page: <KIND_WORDS[kind]>", then ", <child_first_name>" when
    there is a child, then ", absent <absent_from> to <absent_to>" (ISO dates) for an absence, then "."; a newline;
    then the parent's words (`body`) as sent. E.g. "From the parent's page: Absence, Asha, absent 2027-01-04 to
    2027-01-05.\\nFever." / "From the parent's page: Grievance.\\nThe bus was late."."""
    head = f"From the parent's page: {KIND_WORDS[row['kind']]}"
    if row["child_first_name"]:
        head += f", {row['child_first_name']}"
    if row["kind"] == "absence":
        head += f", absent {row['absent_from'].isoformat()} to {row['absent_to'].isoformat()}"
    return f"{head}.\n{row['body']}"


def stops(e: BaseException) -> bool:
    """True when `e` means every request would fail the same way (ADR 0164 item 10): `getattr(e, "status", None)` is
    None, 401, 403, or 500-599. The relay reads the status by attribute: engine/desk never imports the adapter."""
    status = getattr(e, "status", None)
    return status is None or status in (401, 403) or 500 <= status <= 599


def relay(
    conn: db.Conn,
    tenant: db.Id,
    chat: Chat,
    done: Callable[[], None] = lambda: None,
    failed: Callable[[], None] = lambda: None,
) -> tuple[int, int]:
    """Posts every `waiting` request → (posted, waiting).

    For each row: no phone → counted as waiting, Chatwoot not asked. Else `chat.find_conversation(phone)`. When it
    raises an exception `e` whose `getattr(e, "status", None)` is None, 401, 403 or 500-599 (`stops(e)`), the run stops
    and `e` goes up unchanged (ADR 0164 item 10: Chatwoot is down, refusing the token or broken; requests posted
    before it stay recorded, `done()` having run for each). Any other exception from it (a refusal of this one
    contact, e.g. status 404 or 422) → counted as waiting, `failed()` called once, the loop goes on. None → counted as waiting (the parent has no chat in the school's inbox yet; the next run tries
    again). Else, ALL of the following inside one savepoint (`with conn.transaction():`), so one request that fails
    never stops the newer ones (ADR 0164 item 3):
    1. `row = details(conn, tenant, id)` (the child is read, and logged, only now).
    2. `want = class_label(grade_code, section)` when both are present, else None (no child, or a child in no class).
    3. `have = chat.labels(conversation)`; `classes = [l for l in have if l.startswith("class-")]`. If `classes` is
       non-empty and `classes != [want]` → `chat.set_labels(conversation, [l for l in have if not
       l.startswith("class-")])` (other labels kept, in order), BEFORE the note is posted: the chat falls to the
       office. A chat with no class label, or labelled exactly `want`, is left alone; the relay never adds a label.
    4. `chat.send(conversation, note_for(row), private=True)` (ALWAYS private), then `insert into parent_request_chat
       (request_id, tenant_id, conversation) values (…)`.
    A `psycopg.OperationalError` from steps 1-4 (the database connection lost) goes up too: the run stops. Any other
    exception from steps 1-4 (a refused label or note, the record refused, a LookupError) → that request is counted as
    waiting (its savepoint rolled back, nothing recorded, tried again next run), `failed()` is called once for it, and
    the loop goes on; nothing about it is printed or logged here. After a request is posted and recorded, `done()`
    (the command line passes `conn.commit`, so a request posted is recorded before the next is tried; tests pass
    nothing). → `posted` counts the recorded ones, `waiting` every other row (those that failed included)."""
    posted = still = 0
    for row in waiting(conn, tenant):
        if not row["phone"]:
            still += 1
            continue
        try:
            conversation = chat.find_conversation(row["phone"])
        except Exception as e:
            if stops(e):  # Chatwoot is down or refusing the token: every request would fail the same way
                raise
            still += 1
            failed()
            continue
        if conversation is None:
            still += 1
            continue
        try:
            with conn.transaction():
                info = details(conn, tenant, row["id"])
                want = None
                if info["grade_code"] and info["section"]:
                    want = class_label(info["grade_code"], info["section"])
                have = chat.labels(conversation)
                classes = [lb for lb in have if lb.startswith("class-")]
                if classes and classes != [want]:
                    chat.set_labels(conversation, [lb for lb in have if not lb.startswith("class-")])
                chat.send(conversation, note_for(info), private=True)
                conn.execute(
                    "insert into parent_request_chat (request_id, tenant_id, conversation) values (%s, %s, %s)",
                    (row["id"], tenant, conversation),
                )
        except psycopg.OperationalError:
            raise
        except Exception:  # one request's failure never blocks the newer ones; nothing is printed or logged
            still += 1
            failed()
            continue
        done()
        posted += 1
    return posted, still
