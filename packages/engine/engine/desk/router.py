"""The Chatwoot router (ADR 0147 items 6, 8, 10, 11): a new chat on the school's WhatsApp number is labelled with the
class of the parent's one active child and assigned to that class's team, and (only when sending is on) answered with
a one-time sign-in link to the parent's page. A number held by no parent, a parent with children in more than one class
(or none, or a child with no class) is left unlabelled for the office.

Chatwoot is reached only through the `chat` passed in (engine/adapters/chatwoot.py's `Chatwoot`, built by the route);
the desk wing never imports an adapter. Nothing here prints or logs a name, a phone, a token or a parent's words.
Chatwoot's webhook signing (checked 7 Dec 2026): https://www.chatwoot.com/docs/product/features/webhooks —
`X-Chatwoot-Signature: sha256=<hex HMAC-SHA256(secret, "{timestamp}.{raw_body}")>`, `X-Chatwoot-Timestamp` (seconds).
"""

from typing import Any, Protocol

from engine.core import db

SEND_ENV = "DESK_SEND"  # "on" (spaces, case aside) sends to parents; anything else, or unset: nothing
TEAMS_ENV = "CHATWOOT_CLASS_TEAMS"  # JSON {"<class label>": <Chatwoot team id>}; unset → no team is assigned
SIGN_IN_ENV = "DESK_SIGN_IN_URL"  # the site's page that takes the link (#1063): https://<site>/<path>
SECRET_ENV = "CHATWOOT_WEBHOOK_SECRET"  # the webhook's secret, shown by Chatwoot when the webhook is made
MAX_AGE_S = 300  # a signed call older (or further in the future) than this is refused: Chatwoot's advice
LINK_MINUTES = 10  # parent_wa_link's own limit (its check: expires_at <= created_at + 10 minutes)


class Chat(Protocol):
    """What the router needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has these)."""

    def labels(self, conversation: int) -> list[str]: ...
    def set_labels(self, conversation: int, labels: list[str]) -> None: ...
    def assign_team(self, conversation: int, team: int) -> None: ...
    def send(self, conversation: int, text: str, *, private: bool) -> None: ...


def ten_digits(raw: str | None) -> str | None:
    """ADR 0147 item 11. Spaces, '-', '(' and ')' removed, then: '+91' or '91' followed by ten digits, or ten digits
    alone → the ten digits. Anything else (another country, too short, letters, None, '') → None (the office's)."""
    raise NotImplementedError


def phone_of(event: dict[str, Any]) -> str | None:
    """The sender's number in a `conversation_created` event: `meta.sender.phone_number` when present and not empty,
    else `contact_inbox.source_id` (a WhatsApp chat's is the number in digits); a missing key at any level → None.
    Not normalised here."""
    raise NotImplementedError


def class_label(grade_code: str, section: str) -> str:
    """The Chatwoot label of a class: "class-<grade>-<section>", each part lower-cased with every run of characters
    other than a-z and 0-9 turned into one '-' and '-' trimmed from both ends: ('K2', 'F') → 'class-k2-f',
    ('Grade 3', ' B ') → 'class-grade-3-b'. No name is ever in a label."""
    raise NotImplementedError


def signed(secret: str, timestamp: str | None, body: bytes, signature: str | None, now: float) -> bool:
    """True only when `signature` == "sha256=" + hex HMAC-SHA256(key=secret, msg=f"{timestamp}.".encode() + body),
    compared with `hmac.compare_digest`, and `timestamp` is whole seconds within MAX_AGE_S of `now` either way.
    A missing signature or timestamp, an empty secret, or a timestamp that is not digits → False."""
    raise NotImplementedError


def sending_on(env: dict[str, str]) -> bool:
    """`env[SEND_ENV]`, stripped and lower-cased, is exactly "on". Default (missing) → False."""
    raise NotImplementedError


def class_teams(env: dict[str, str]) -> dict[str, int]:
    """`env[TEAMS_ENV]` as JSON {label: team id}; missing, empty or not a JSON object → {}. Values made int."""
    raise NotImplementedError


def new_link(conn: db.Conn, tenant: db.Id, parent: db.Id, phone: str) -> str:
    """Makes one sign-in link → the token. The token is `secrets.token_urlsafe(32)`; the row stores only its sha-256
    hex digest: `insert into parent_wa_link (tenant_id, parent_id, phone, token_hash, expires_at) values (…,
    now() + interval '10 minutes')`. The token itself is returned, never stored, printed or logged."""
    raise NotImplementedError


def the_class(conn: db.Conn, parent: db.Id) -> str | None:
    """The label of the parent's one class, or None. Rows of `pii.parent_class(parent)` (one per active child); when
    their set of `class_id`s is exactly one id and it is not null → `class_label(grade_code, section)` of that
    `school_class`; no row, a null class_id, or two or more ids → None."""
    raise NotImplementedError


def route(
    conn: db.Conn,
    tenant: db.Id,
    chat: Chat,
    conversation: int,
    raw_phone: str | None,
    env: dict[str, str],
) -> str:
    """Routes one new chat → "class" (labelled), "office" (a parent, left unlabelled), or "unknown" (no parent's number).

    1. `ten_digits(raw_phone)`; None → "unknown". `select pii.parent_by_phone(tenant, phone) as id`; null → "unknown".
       An unknown number touches Chatwoot not at all.
    2. `the_class(conn, parent)` → label. A label: `chat.set_labels(conversation, sorted(set(chat.labels(conversation))
       | {label}))` (Chatwoot replaces the list, so keep what is there); then, if `class_teams(env)` has the label,
       `chat.assign_team(conversation, team)`. No label → no label and no team.
    3. Only when `sending_on(env)` and `env.get(SIGN_IN_ENV)` is set: `token = new_link(conn, tenant, parent, phone)`
       and `chat.send(conversation, link_words(env[SIGN_IN_ENV], token), private=False)` — for "class" and "office"
       alike. Sending off → no link row and no message.
    → "class" when labelled, else "office"."""
    raise NotImplementedError


def link_words(url: str, token: str) -> str:
    """The message the parent gets: f"Open your family's page: {url}?token={token}\\nThe link works once, for
    {LINK_MINUTES} minutes." (no name)."""
    raise NotImplementedError
