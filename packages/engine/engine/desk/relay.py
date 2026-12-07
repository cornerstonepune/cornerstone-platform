"""The relay (ADR 0147 items 4, 6, 12): each request a parent sent from their page (`pii.parent_request`, channel
'page') is posted into that parent's Chatwoot chat as a PRIVATE NOTE, and the chat recorded in `parent_request_chat`,
so the desk sees it where it answers. Run by `engine desk relay` (n8n or cron will trigger it; nothing runs it yet).

A private note is seen only by the school's agents, never by the parent, so the relay needs no send switch (ADR 0147
item 8 holds: nothing here reaches a parent). Chatwoot is reached only through the `chat` passed in
(engine/adapters/chatwoot.py's `Chatwoot`, built by the command line); the desk wing never imports an adapter. Nothing
here prints or logs a name, a phone or a parent's words.

A note about one child never lands in a chat labelled with another class (ADR 0147 item 13): before posting, a chat
whose class labels are not exactly the form's child's class loses its class labels, so it falls to the office. The
child's name and class are read only through `pii.requests_to_relay`, which logs each child named; the engine's role
(app_engine) has no grant on `pii.child`, so no other read of a `pii` table belongs here.
"""

from collections.abc import Callable
from typing import Any, Protocol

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
    `select * from pii.requests_to_relay(%s, %s::timestamptz)` with (tenant, CHAT_SINCE). Each row: id, kind, body,
    absent_from, absent_to, phone (may be null), child_first_name, grade_code, section (each null when the request
    names no child; the last two null when the child is in no class). The function filters (channel 'page', since
    CHAT_SINCE, no `parent_request_chat` row yet), orders and logs; this reads nothing else."""
    return conn.execute(
        "select * from pii.requests_to_relay(%s, %s::timestamptz)", (tenant, CHAT_SINCE)
    ).fetchall()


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


def relay(
    conn: db.Conn, tenant: db.Id, chat: Chat, done: Callable[[], None] = lambda: None
) -> tuple[int, int]:
    """Posts every `waiting` request → (posted, waiting for a chat).

    For each row: no phone → counted as waiting, Chatwoot not asked. Else `chat.find_conversation(phone)`; None →
    counted as waiting (the parent has no chat in the school's inbox yet; the next run tries again). Else:
    1. `want = class_label(grade_code, section)` when both are present, else None (no child, or a child in no class).
    2. `have = chat.labels(conversation)`; `classes = [l for l in have if l.startswith("class-")]`. If `classes` is
       non-empty and `classes != [want]` → `chat.set_labels(conversation, [l for l in have if not
       l.startswith("class-")])` (other labels kept, in order), BEFORE the note is posted: the chat falls to the
       office. A chat with no class label, or labelled exactly `want`, is left alone; the relay never adds a label.
    3. `chat.send(conversation, note_for(row), private=True)` (ALWAYS private), then `insert into parent_request_chat
       (request_id, tenant_id, conversation) values (…)`, then `done()` (the command line passes `conn.commit`, so a
       request posted is recorded before the next is tried; tests pass nothing)."""
    posted = still = 0
    for row in waiting(conn, tenant):
        conversation = chat.find_conversation(row["phone"]) if row["phone"] else None
        if conversation is None:
            still += 1
            continue
        want = None
        if row["grade_code"] and row["section"]:
            want = class_label(row["grade_code"], row["section"])
        have = chat.labels(conversation)
        classes = [lb for lb in have if lb.startswith("class-")]
        if classes and classes != [want]:
            chat.set_labels(conversation, [lb for lb in have if not lb.startswith("class-")])
        chat.send(conversation, note_for(row), private=True)
        conn.execute(
            "insert into parent_request_chat (request_id, tenant_id, conversation) values (%s, %s, %s)",
            (row["id"], tenant, conversation),
        )
        done()
        posted += 1
    return posted, still
