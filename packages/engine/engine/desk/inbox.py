"""The educators' parent tickets (SO-class-desk, ADR 0150 items 3-5): the queue of the chats of the classes a member of
staff teaches today, one ticket, an answer, answered-and-close, and (coordinator and head) put a chat in a class.

The website works out who may see what (`pii.my_ticket_classes()` → class labels `class-<grade>-<section>`, or "every
class" for the coordinator and head) and passes it in; this module never trusts a chat id alone: before any read of one
chat or write to it, it reads the chat's labels from Chatwoot and refuses one that carries none of the caller's class
labels (`NotYours`). Labels passed that are not class labels are ignored, so no list of labels reaches "every grievance".

Chatwoot is reached only through the `chat` passed in (engine/adapters/chatwoot.py's `Chatwoot`, built by the route);
the desk wing never imports an adapter. Nothing returned carries a phone number (ADR 0147 item 15): a parent is their
Chatwoot name, or "A parent" when that name is a number. Nothing here logs a name, a phone or a parent's words.
Chatwoot's message_type (UNVERIFIED mapping, engine/adapters/chatwoot.py): 0 incoming, 1 outgoing, 2 activity, 3 template.
"""

from collections.abc import Mapping
from typing import Protocol

CLASS = "class-"  # a class label is "class-<grade>-<section>", as the router writes it (#1079)
TOPICS = ("absence", "concern", "grievance", "admissions", "transport", "events", "other")
SHOWS = ("waiting", "answered", "all")
SEND_ENV = (
    "DESK_SEND"  # "on" (spaces, case aside) sends to parents; anything else, or unset: a note, and says so
)
LAST_CHARS = 80  # the queue shows this much of a chat's last message
NO_NAME = "A parent"  # who a parent is when Chatwoot has no name for them but their number


class NotYours(Exception):
    """The chat carries none of the caller's class labels (and the caller is not "every class")."""


class Chat(Protocol):
    """What the desk inbox needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has these, #1075 and #1106)."""

    def chats(self, label: str | None, status: str) -> list[dict]: ...
    def chat(self, conversation: int) -> dict: ...
    def messages(self, conversation: int) -> list[dict]: ...
    def labels(self, conversation: int) -> list[str]: ...
    def set_labels(self, conversation: int, labels: list[str]) -> None: ...
    def send(self, conversation: int, text: str, *, private: bool) -> None: ...
    def set_status(self, conversation: int, status: str) -> None: ...


def sending_on(env: Mapping[str, str]) -> bool:
    """`env[SEND_ENV]`, stripped and lower-cased, is exactly "on". Missing → False. (The router's rule, #1079.)"""
    return env.get(SEND_ENV, "").strip().lower() == "on"


def classes(labels: list[str] | None) -> list[str]:
    """Only the labels that start with CLASS and have something after it, in their order; None → []."""
    return [x for x in labels or [] if x.startswith(CLASS) and len(x) > len(CLASS)]


def parent_name(raw: str | None) -> str:
    """`raw` stripped; NO_NAME when it is None, empty, or made only of digits, '+', spaces, '-', '(' and ')'."""
    name = (raw or "").strip()
    return NO_NAME if not name.strip("0123456789+ -()") else name


def yours(chat: Chat, conversation: int, *, labels: list[str], every: bool) -> list[str]:
    """`chat.labels(conversation)` (always read, even for `every`); `NotYours` unless `every` or one of
    `classes(labels)` is among them. → the chat's labels."""
    have = chat.labels(conversation)
    if not every and not set(classes(labels)) & set(have):
        raise NotYours
    return have


def _sender(c: dict) -> str | None:
    return ((c.get("meta") or {}).get("sender") or {}).get("name")


def _last(c: dict) -> dict | None:
    return c.get("last_non_activity_message")


def _from(m: dict | None) -> str:
    if m is None:
        return "school"
    return "note" if m.get("private") else "parent" if m.get("message_type") == 0 else "school"


def _state(c: dict, last_from: str) -> str:
    return "answered" if c.get("status") == "resolved" or last_from == "school" else "waiting"


def _topic(have: list[str]) -> str | None:
    return next((x for x in have if x in TOPICS), None)


def _row(c: dict) -> dict:
    m = _last(c)
    last_from = _from(m)
    return {
        "id": c["id"],
        "labels": classes(c.get("labels")),
        "topic": _topic(c.get("labels") or []),
        "who": parent_name(_sender(c)),
        "last": ((m or {}).get("content") or "")[:LAST_CHARS],
        "last_from": last_from,
        "since": m["created_at"] if m else c.get("timestamp"),
        "state": _state(c, last_from),
    }


def _fetch(chat: Chat, wanted: list[str], every: bool, status: str) -> list[dict]:
    if every:
        return chat.chats(None, status)
    merged: dict[int, dict] = {}
    for label in wanted:
        for c in chat.chats(label, status):
            if _wanted(c, wanted):
                merged.setdefault(c["id"], c)
    return list(merged.values())


def _wanted(c: dict, wanted: list[str]) -> bool:
    return bool(set(wanted) & set(c.get("labels") or []))


def queue(chat: Chat, *, labels: list[str], every: bool, show: str) -> list[dict]:
    """The rows of the caller's queue, waiting first (longest wait first), then answered (newest first).
    `show` not in SHOWS → ValueError. Never a phone number, never `meta.sender` itself."""
    if show not in SHOWS:
        raise ValueError("show is not one of SHOWS")
    found = _fetch(chat, classes(labels), every, "open" if show == "waiting" else "all")
    seen = {c["id"]: c for c in found}.values()  # one row per chat, whatever the pages and labels brought
    rows = [r for r in map(_row, seen) if show == "all" or r["state"] == show]
    waiting = sorted((r for r in rows if r["state"] == "waiting"), key=lambda r: r["since"])
    answered = sorted((r for r in rows if r["state"] == "answered"), key=lambda r: -r["since"])
    return waiting + answered


def _message(m: dict) -> dict:
    kind = _from(m)
    name = (m.get("sender") or {}).get("name")
    who = parent_name(name) if kind == "parent" else name or "School"
    return {"at": m["created_at"], "kind": kind, "who": who, "text": m.get("content") or ""}


def ticket(chat: Chat, conversation: int, *, labels: list[str], every: bool) -> dict:
    """One chat, after `yours()`: its class labels, topic, who, state, can_reply and its messages without activity."""
    yours(chat, conversation, labels=labels, every=every)
    c = chat.chat(conversation)
    kept = [_message(m) for m in chat.messages(conversation) if m.get("message_type") != 2]
    return {
        "id": c["id"],
        "labels": classes(c.get("labels")),
        "topic": _topic(c.get("labels") or []),
        "who": parent_name(_sender(c)),
        "state": _state(c, kept[-1]["kind"] if kept else "parent"),
        "can_reply": bool(c.get("can_reply")),
        "messages": kept,
    }


def _why_note(chat: Chat, conversation: int, as_note: bool, env: Mapping[str, str]) -> str | None:
    if as_note:
        return "asked"
    if not sending_on(env):
        return "sending_off"
    return None if chat.chat(conversation).get("can_reply") else "window_closed"


def answer(
    chat: Chat,
    conversation: int,
    text: str,
    *,
    labels: list[str],
    every: bool,
    as_note: bool,
    signer: str,
    env: Mapping[str, str],
) -> dict:
    """Signed text, sent to the parent or saved as a note for staff (and why). Blank text or signer → ValueError."""
    if not text.strip():
        raise ValueError("Write the answer first")
    if not signer.strip():
        raise ValueError("Say who is answering")
    yours(chat, conversation, labels=labels, every=every)
    why = _why_note(chat, conversation, as_note, env)
    chat.send(conversation, f"{signer.strip()}\n{text.strip()}", private=why is not None)
    return {"as": "message" if why is None else "note", "why": why}


def close(chat: Chat, conversation: int, *, labels: list[str], every: bool) -> None:
    """Answered and close: `yours()`, then `chat.set_status(conversation, "resolved")`."""
    yours(chat, conversation, labels=labels, every=every)
    chat.set_status(conversation, "resolved")


def put_in_class(chat: Chat, conversation: int, label: str, *, every: bool) -> list[str]:
    """Coordinator and head only: the chat's class labels replaced by `label` alone, the others kept. → new labels."""
    if not every:
        raise PermissionError("Only the coordinator or the head puts a chat in a class.")
    if label not in classes([label]):
        raise ValueError("Say which class")
    kept = [x for x in chat.labels(conversation) if x not in classes([x])]
    chat.set_labels(conversation, [*kept, label])
    return [*kept, label]
