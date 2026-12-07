"""The relay (ADR 0147 items 4, 6, 12): each request a parent sent from their page (`pii.parent_request`, channel
'page') is posted into that parent's Chatwoot chat as a PRIVATE NOTE, and the chat recorded in `parent_request_chat`,
so the desk sees it where it answers. Run by `engine desk relay` (n8n or cron will trigger it; nothing runs it yet).

A private note is seen only by the school's agents, never by the parent, so the relay needs no send switch (ADR 0147
item 8 holds: nothing here reaches a parent). Chatwoot is reached only through the `chat` passed in
(engine/adapters/chatwoot.py's `Chatwoot`, built by the command line); the desk wing never imports an adapter. Nothing
here prints or logs a name, a phone or a parent's words.
"""

from collections.abc import Callable
from typing import Any, Protocol

from engine.core import db
from engine.desk.check import CHAT_SINCE  # noqa: F401  (`waiting` counts from it)

KIND_WORDS = {"absence": "Absence", "concern": "Concern", "grievance": "Grievance"}


class Chat(Protocol):
    """What the relay needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has these)."""

    def find_conversation(self, phone: str) -> int | None: ...
    def send(self, conversation: int, text: str, *, private: bool) -> None: ...


def waiting(conn: db.Conn, tenant: db.Id) -> list[dict[str, Any]]:
    """The school's requests still to post, oldest first (`created_at`, then `id`): `pii.parent_request` r with
    `r.tenant_id = tenant`, `r.channel = 'page'`, `r.created_at >= CHAT_SINCE::timestamptz` and no
    `parent_request_chat` row for `r.id`. Each row: id, kind, body, absent_from, absent_to, phone (`pii.parent.phone`
    of `r.parent_id`, may be null), child_first_name (`pii.child.first_name` of `r.child_id`, null when no child)."""
    raise NotImplementedError


def note_for(row: dict[str, Any]) -> str:
    """The private note: first line "From the parent's page: <KIND_WORDS[kind]>", then ", <child_first_name>" when
    there is a child, then ", absent <absent_from> to <absent_to>" (ISO dates) for an absence, then "."; a newline;
    then the parent's words (`body`) as sent. E.g. "From the parent's page: Absence, Asha, absent 2027-01-04 to
    2027-01-05.\\nFever." / "From the parent's page: Grievance.\\nThe bus was late."."""
    raise NotImplementedError


def relay(
    conn: db.Conn, tenant: db.Id, chat: Chat, done: Callable[[], None] = lambda: None
) -> tuple[int, int]:
    """Posts every `waiting` request → (posted, waiting for a chat).

    For each row: no phone → counted as waiting, Chatwoot not asked. Else `chat.find_conversation(phone)`; None →
    counted as waiting (the parent has no chat in the school's inbox yet; the next run tries again). Else
    `chat.send(conversation, note_for(row), private=True)` (ALWAYS private), then `insert into parent_request_chat
    (request_id, tenant_id, conversation) values (…)`, then `done()` (the command line passes `conn.commit`, so a
    request posted is recorded before the next is tried; tests pass nothing)."""
    raise NotImplementedError
