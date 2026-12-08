"""The educators' parent tickets (SO-class-desk, ADR 0150 items 3-5): the queue of the chats of the classes a member of
staff teaches today, one ticket, an answer, answered-and-close, and (coordinator and head) put a chat in a class.

The website works out who may see what (`pii.my_ticket_classes()` → class labels `class-<grade>-<section>`, or "every
class" for the coordinator and head) and passes it in; this module never trusts a chat id alone: before any read of one
chat or write to it, it reads the chat's labels from Chatwoot and refuses one that carries none of the caller's class
labels (`NotYours`). Labels passed that are not class labels are ignored, so no list of labels reaches "every grievance".

Chatwoot is reached only through the `chat` passed in (engine/adapters/chatwoot.py's `Chatwoot`, built by the route);
the desk wing never imports an adapter. Nothing returned carries a phone number (ADR 0147 item 15): a parent is their
Chatwoot name, or "A parent" when that name is a number. Nothing here logs a name, a phone or a parent's words.
The child's first name beside the parent (ADR 0150 item 7, drawing E2) comes through `kids`, passed in by the route:
the logged `pii.desk_children` door. The contact's phone is turned into ten digits here (`router.ten_digits`, ADR 0147
item 11) and goes only to `kids`; it is never in a row, a ticket, an error or a log.
Chatwoot's message_type (UNVERIFIED mapping, engine/adapters/chatwoot.py): 0 incoming, 1 outgoing, 2 activity, 3 template.
"""

import re
from collections.abc import Mapping
from typing import Protocol

from engine.desk.router import ten_digits

CLASS = "class-"  # a class label is "class-<grade>-<section>", as the router writes it (#1079)
TOPICS = ("absence", "concern", "grievance", "admissions", "transport", "events", "other")
SHOWS = ("waiting", "answered", "all")
SEND_ENV = (
    "DESK_SEND"  # "on" (spaces, case aside) sends to parents; anything else, or unset: a note, and says so
)
LAST_CHARS = 80  # the queue shows this much of a chat's last message
PHONE = re.compile(r"[0-9+\-.()/\s]*")  # a "name" of only digits, spaces and phone punctuation is a phone
NO_NAME = "A parent"  # who a parent is when Chatwoot has no name for them but their number


class NotYours(Exception):
    """The chat carries none of the caller's class labels (and the caller is not "every class")."""


class Chat(Protocol):
    """What the desk inbox needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has these, #1075 and #1106)."""

    def chats(self, label: str | None, status: str) -> list[dict]: ...
    def chat(self, conversation: int) -> dict: ...
    def messages(self, conversation: int, before: int | None = None) -> list[dict]: ...
    def labels(self, conversation: int) -> list[str]: ...
    def set_labels(self, conversation: int, labels: list[str]) -> None: ...
    def send(self, conversation: int, text: str, *, private: bool) -> None: ...
    def set_status(self, conversation: int, status: str) -> None: ...


class Kids(Protocol):
    """The child's-first-name door (engine/api/routes/desk.py `get_kids`): the first names of the active children of
    the family of the parent whose ten-digit phone is `phone`, who sit today in one of the classes `labels` names
    (class labels); `labels` None → any class of the school. → first names, in the door's order (may be [])."""

    def __call__(self, phone: str, labels: list[str] | None) -> list[str]: ...


def sending_on(env: Mapping[str, str]) -> bool:
    """`env[SEND_ENV]`, stripped and lower-cased, is exactly "on". Missing → False. (The router's rule, #1079.)"""
    return env.get(SEND_ENV, "").strip().lower() == "on"


def classes(labels: list[str] | None) -> list[str]:
    """Only the labels that start with CLASS and have something after it, in their order; None → []."""
    return [x for x in labels or [] if x.startswith(CLASS) and len(x) > len(CLASS)]


def parent_name(raw: str | None) -> str:
    """`raw` stripped; NO_NAME when it is None, empty, or made only of digits, '+', spaces, '-', '(' and ')'."""
    name = (raw or "").strip()
    return NO_NAME if PHONE.fullmatch(name) else name


def yours(chat: Chat, conversation: int, *, labels: list[str], every: bool) -> list[str]:
    """`chat.labels(conversation)` (always read, even for `every`); `NotYours` unless `every` or one of
    `classes(labels)` is among them. → the chat's labels."""
    have = chat.labels(conversation)
    if not every and not set(classes(labels)) & set(have):
        raise NotYours
    return have


def child_words(names: list[str]) -> str | None:
    """The children as the page says them: [] → None; ["Arjun"] → "Arjun"; ["Ishaan", "Tara"] → "Ishaan and Tara";
    three or more → all but the last joined ", ", then " and " and the last: "A, B and C". Names stripped; blank ones
    dropped first; the order given is kept."""
    names = [n.strip() for n in names if n and n.strip()]
    if len(names) < 2:
        return names[0] if names else None
    return f"{', '.join(names[:-1])} and {names[-1]}"


def child_of(c: dict, kids: Kids | None, *, labels: list[str], every: bool) -> str | None:
    """The `child` of a queue row or a ticket for the chat `c` (a chat as `Chat.chats` / `Chat.chat` give it).

    None, and `kids` is not called, when: `kids` is None; or `ten_digits(c["meta"]["sender"]["phone_number"])` is None
    (no number, another country, a missing key at any level). Which classes are asked for:
    - not `every`: the chat's own class labels (`classes(c["labels"])`) that are also in `classes(labels)`, in the
      chat's order; none → None with no call (the caller never learns a child outside the classes they teach today);
    - `every`: the chat's own class labels; a chat with no class label → None (any class of the school).
    → `child_words(kids(phone, which))`."""
    phone = ten_digits(((c.get("meta") or {}).get("sender") or {}).get("phone_number"))
    if kids is None or phone is None:
        return None
    own = classes(c.get("labels"))
    which = own or None if every else [x for x in own if x in classes(labels)]
    if which == []:
        return None
    return child_words(kids(phone, which))


def words(m: dict | None) -> str:
    """A message's words as the page shows them (#1209): its `content`, stripped, when it has any; else what it was, from
    its first attachment's `file_type` (UNVERIFIED field name, as the message_type mapping above): image "(a photo)",
    audio "(a voice note)", video "(a video)", file "(a file)", location "(a location)", contact "(a contact)"; any other
    type, no attachment, or `m` None → "(no words)". The queue's `last` is `words(...)` cut to LAST_CHARS, but "" for
    a chat with no last message at all (it would read "You: (no words)", a message nobody wrote); a ticket
    message's `text` is `words(m)`."""
    m = m or {}
    if said := (m.get("content") or "").strip():
        return said
    kinds = {
        "image": "a photo",
        "audio": "a voice note",
        "video": "a video",
        "file": "a file",
        "location": "a location",
        "contact": "a contact",
    }
    first = next(iter(m.get("attachments") or []), None) or {}
    return f"({kinds[k]})" if (k := first.get("file_type")) in kinds else "(no words)"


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


def _said(chat: Chat, c: dict) -> dict | None:
    """The chat's newest message the parent can see (#1223): not a note (private) and not activity. When
    `last_non_activity_message` is not private (or None) it is that message and nothing is called; when it is a note,
    the newest message of `chat.messages(c["id"])` (one call) whose message_type is not 2 and that is not private, or
    None when there is none. A note for staff must not move a ticket: it is not an answer (ADR 0150 item 3)."""
    m = _last(c)
    if m is None or not m.get("private"):
        return m
    return next(
        (x for x in reversed(chat.messages(c["id"])) if x.get("message_type") != 2 and not x.get("private")),
        None,
    )


def _row(chat: Chat, c: dict) -> dict:
    m = _said(chat, c)
    last_from = _from(m)
    return {
        "id": c["id"],
        "labels": classes(c.get("labels")),
        "topic": _topic(c.get("labels") or []),
        "who": parent_name(_sender(c)),
        "last": words(m)[:LAST_CHARS] if m else "",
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


def _oldest(r: dict) -> tuple[bool, int]:
    return r["since"] is None, r["since"] or 0  # no time sorts last


def _newest(r: dict) -> tuple[bool, int]:
    return r["since"] is None, -(r["since"] or 0)


def queue(chat: Chat, *, labels: list[str], every: bool, show: str, kids: Kids | None = None) -> list[dict]:
    """The rows of the caller's queue. Each row also has "child": `child_of(chat, kids, labels=labels, every=every)`
    for its chat (ADR 0150 item 7), asked only for the rows kept after the `show` filter. `show` not in SHOWS → ValueError.

    Fetch: status "open" when show is "waiting", else "all". `every` → `chat.chats(None, status)` once (chats with no
    class label included); else `chat.chats(label, status)` once per label of `classes(labels)` (none → no call, []),
    merged by id, and a chat is kept only if its own `labels` hold one of those class labels.
    A row: {"id", "labels": the chat's class labels ([] = no class), "topic": its first label in TOPICS or None,
    "who": parent_name(meta.sender.name); with m = `_said(chat, c)` (#1223: a note for staff moves nothing):
    "last": words(m) cut to LAST_CHARS ("" when m is None), "last_from": "parent" if m's message_type is 0, else
    "school", "since": m's created_at (epoch s; the chat's `timestamp` when m is None),
    "state": "answered" when the chat's status is "resolved" or last_from is "school", else "waiting"}.
    Then only the rows whose state is `show` (all for "all"). Order: waiting rows first, smallest `since` first (the
    longest wait); then answered rows, largest `since` first. Never a phone number, never `meta.sender` itself."""
    if show not in SHOWS:
        raise ValueError("show is not one of SHOWS")
    found = _fetch(chat, classes(labels), every, "open" if show == "waiting" else "all")
    seen = {c["id"]: c for c in found}.values()  # one row per chat, whatever the pages and labels brought
    rows = [
        {**r, "child": child_of(c, kids, labels=labels, every=every)}
        for c, r in ((c, _row(chat, c)) for c in seen)
        if show == "all" or r["state"] == show
    ]
    waiting = sorted((r for r in rows if r["state"] == "waiting"), key=_oldest)
    answered = sorted((r for r in rows if r["state"] == "answered"), key=_newest)
    return waiting + answered


def _message(m: dict) -> dict:
    kind = _from(m)
    name = (m.get("sender") or {}).get("name")
    who = parent_name(name) if kind == "parent" else name or "School"
    return {"at": m["created_at"], "kind": kind, "who": who, "text": words(m)}


def ticket(
    chat: Chat, conversation: int, *, labels: list[str], every: bool, kids: Kids | None = None
) -> dict:
    """One chat, after `yours()`. Also "child": `child_of(the chat, kids, labels=labels, every=every)` (ADR 0150 item 7). `chat.chat(conversation)` and `chat.messages(conversation)` →
    {"id", "labels" (class ones), "topic", "who", "state", "can_reply": bool(the chat's can_reply),
    "messages": [{"at": created_at, "kind", "who", "text": words(message)}]}, oldest first as the adapter gives them.
    Activity messages (message_type 2) are dropped. kind: "note" when private, "parent" when message_type 0, else
    "school". who: parent_name(sender.name) for a parent's message, else sender.name or "School".
    "who", "topic" and "state" as in `queue` (state from the chat's status and its last kept message that is not a
    note, #1223: a note for staff leaves the state as it was)."""
    yours(chat, conversation, labels=labels, every=every)
    c = chat.chat(conversation)
    kept = [_message(m) for m in chat.messages(conversation) if m.get("message_type") != 2]
    return {
        "id": c["id"],
        "labels": classes(c.get("labels")),
        "topic": _topic(c.get("labels") or []),
        "who": parent_name(_sender(c)),
        "state": _state(c, next((k["kind"] for k in reversed(kept) if k["kind"] != "note"), _from(None))),
        "can_reply": bool(c.get("can_reply")),
        "child": child_of(c, kids, labels=labels, every=every),
        "messages": kept,
    }


PARENT_PAGES = 5  # pages of messages read per chat for a parent's page
MESSAGE_PAGE = 20  # a full page of Chatwoot messages (UNVERIFIED); a shorter one is the oldest


def _history(chat: Chat, conversation: int) -> tuple[list[dict], bool]:
    """The latest PARENT_PAGES pages of a chat's messages, oldest first, and whether older ones remain."""
    page = got = chat.messages(conversation)
    for _ in range(PARENT_PAGES - 1):
        if len(page) < MESSAGE_PAGE:
            return got, False
        page = chat.messages(conversation, before=page[0]["id"])
        if not page or page[0]["id"] >= got[0]["id"]:
            return got, False
        got = page + got
    return got, len(page) >= MESSAGE_PAGE


def parent_chats(chat: Chat, phone: str) -> list[dict]:
    """The chats of one parent's number, for that parent's own page (#1274, ADR 0191): every status of the inbox, those whose
    `meta.sender.phone_number` (digits only) is "91" + the ten-digit `phone`; a phone that is not ten digits → ValueError.
    Only message_type 0 (the parent) and 1 (the school), never `private` (a staff note) or activity or a template. Each →
    {"conversation", "state" (closed when resolved, else waiting when the last kept message is the parent's, else answered),
    "updated" (the last kept message's time), "older": True when the chat has more messages than the ``PARENT_PAGES`` latest
    pages (the page then says they are on WhatsApp), "messages": [{"at", "from": "you" | "school", "name" (school side only),
    "text"}]}; a chat with nothing to show is left out; newest chat first. Messages are read back with `before=<oldest id>`."""
    if not re.fullmatch(r"[0-9]{10}", phone):
        raise ValueError("The phone is ten digits.")
    mine = [
        c
        for c in chat.chats(None, "all")
        if re.sub(r"\D", "", ((c.get("meta") or {}).get("sender") or {}).get("phone_number") or "")
        == f"91{phone}"
    ]
    out = []
    for c in {c["id"]: c for c in mine}.values():
        earlier, older = _history(chat, c["id"])
        kept = [
            {
                "at": m["created_at"],
                "from": "you" if m["message_type"] == 0 else "school",
                **(
                    {"name": (m.get("sender") or {}).get("name") or "School"}
                    if m["message_type"] == 1
                    else {}
                ),
                "text": words(m),
            }
            for m in earlier
            if m.get("message_type") in (0, 1) and not m.get("private")
        ]
        if kept:
            state = (
                "closed"
                if c.get("status") == "resolved"
                else "waiting"
                if kept[-1]["from"] == "you"
                else "answered"
            )
            out.append(
                {
                    "conversation": c["id"],
                    "state": state,
                    "updated": kept[-1]["at"],
                    "older": older,
                    "messages": kept,
                }
            )
    return sorted(out, key=lambda r: -r["updated"])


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
    """Blank `text` → ValueError("Write the answer first"); blank `signer` → ValueError("Say who is answering"); both
    before any call. Then `yours()`. The content is f"{signer.strip()}\\n{text.strip()}".
    as_note → a private note, {"as": "note", "why": "asked"}.
    Else sending off (`sending_on(env)` False) → a note, {"as": "note", "why": "sending_off"}.
    Else `chat.chat(conversation)["can_reply"]` falsy (WhatsApp's 24 hours are over) → a note,
    {"as": "note", "why": "window_closed"}. Else sent to the parent, {"as": "message", "why": None}."""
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
    """Coordinator and head only: not `every` → PermissionError before any call. `label` not a class label (see
    `classes`) → ValueError before any call. The chat's labels with every class label replaced by `label` alone (the
    others kept, in order, `label` last) → `chat.set_labels` (it overwrites). → the new labels."""
    if not every:
        raise PermissionError("Only the coordinator or the head puts a chat in a class.")
    if label not in classes([label]):
        raise ValueError("Say which class")
    kept = [x for x in chat.labels(conversation) if x not in classes([x])]
    chat.set_labels(conversation, [*kept, label])
    return [*kept, label]
