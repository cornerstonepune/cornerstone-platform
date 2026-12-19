"""The Chatwoot router (ADR 0147 items 6, 8, 10, 11): a new chat on the school's WhatsApp number is labelled with the
class of the parent's one active child and assigned to that class's team, and (only when sending is on) answered with
a one-time sign-in link to the parent's page. A number held by no parent, a parent with children in more than one class
(or none, or a child with no class) is left unlabelled for the office.

Chatwoot is reached only through the `chat` passed in (engine/adapters/chatwoot.py's `Chatwoot`, built by the route);
the desk wing never imports an adapter. Nothing here prints or logs a name, a phone, a token or a parent's words.
Chatwoot's webhook signing (checked 7 Dec 2026): https://www.chatwoot.com/docs/product/features/webhooks —
`X-Chatwoot-Signature: sha256=<hex HMAC-SHA256(secret, "{timestamp}.{raw_body}")>`, `X-Chatwoot-Timestamp` (seconds).
"""

import hashlib
import hmac
import json
import re
import secrets
from typing import Any, Protocol

from engine.core import db, templates

SEND_ENV = "DESK_SEND"  # "on" (spaces, case aside) sends to parents; anything else, or unset: nothing
TEAMS_ENV = "CHATWOOT_CLASS_TEAMS"  # JSON {"<class label>": <Chatwoot team id>}; unset → no team is assigned
SIGN_IN_ENV = "DESK_SIGN_IN_URL"  # the site's page that takes the link (#1063): https://<site>/<path>
SECRET_ENV = "CHATWOOT_WEBHOOK_SECRET"  # the webhook's secret, shown by Chatwoot when the webhook is made
MAX_AGE_S = 300  # a signed call older (or further in the future) than this is refused: Chatwoot's advice
LINK_MINUTES = 10  # parent_wa_link's own limit (its check: expires_at <= created_at + 10 minutes)
ROUTE_FLOW = "desk_route"  # flow_run's flow for routing one conversation once (ADR 0164 item 2); key: the conversation id


class Chat(Protocol):
    """What the router needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot` has these)."""

    def labels(self, conversation: int) -> list[str]: ...
    def set_labels(self, conversation: int, labels: list[str]) -> None: ...
    def assign_team(self, conversation: int, team: int) -> None: ...
    def send(self, conversation: int, text: str, *, private: bool) -> None: ...


def ten_digits(raw: str | None) -> str | None:
    """ADR 0147 item 11. Spaces, '-', '(' and ')' removed, then: '+91' or '91' followed by ten digits, or ten digits
    alone → the ten digits. Anything else (another country, too short, letters, None, '') → None (the office's)."""
    digits = re.sub(r"[\s()-]", "", raw or "")
    m = re.fullmatch(r"(?:\+?91)?(\d{10})", digits)
    return m.group(1) if m else None


def phone_of(event: dict[str, Any]) -> str | None:
    """The sender's number in a `conversation_created` event: `meta.sender.phone_number` when present and not empty,
    else `contact_inbox.source_id` (a WhatsApp chat's is the number in digits); a missing key at any level → None.
    Not normalised here."""
    sender = (event.get("meta") or {}).get("sender") or {}
    return sender.get("phone_number") or (event.get("contact_inbox") or {}).get("source_id") or None


def class_label(grade_code: str, section: str) -> str:
    """The Chatwoot label of a class: "class-<grade>-<section>", each part lower-cased with every run of characters
    other than a-z and 0-9 turned into one '-' and '-' trimmed from both ends: ('K2', 'F') → 'class-k2-f',
    ('Grade 3', ' B ') → 'class-grade-3-b'. No name is ever in a label."""
    part = [re.sub(r"[^a-z0-9]+", "-", x.lower()).strip("-") for x in (grade_code, section)]
    return "class-" + "-".join(part)


def signed(secret: str, timestamp: str | None, body: bytes, signature: str | None, now: float) -> bool:
    """True only when `signature` == "sha256=" + hex HMAC-SHA256(key=secret, msg=f"{timestamp}.".encode() + body),
    compared with `hmac.compare_digest`, and `timestamp` is whole seconds within MAX_AGE_S of `now` either way.
    A missing signature or timestamp, an empty secret, a timestamp that is not digits, or a signature that is not ASCII
    (compare_digest raises on a non-ASCII str: ADR 0164 item 1) → False, never an error."""
    if not (
        secret
        and signature
        and signature.isascii()
        and timestamp
        and timestamp.isascii()
        and timestamp.isdigit()
    ):
        return False
    if abs(now - int(timestamp)) > MAX_AGE_S:
        return False
    want = "sha256=" + hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, signature)


def sending_on(env: dict[str, str]) -> bool:
    """`env[SEND_ENV]`, stripped and lower-cased, is exactly "on". Default (missing) → False."""
    return env.get(SEND_ENV, "").strip().lower() == "on"


def class_teams(env: dict[str, str]) -> dict[str, int]:
    """`env[TEAMS_ENV]` as JSON {label: team id}; missing, empty or not a JSON object → {}. Values made int."""
    try:
        teams = json.loads(env.get(TEAMS_ENV) or "")
        return {str(k): int(v) for k, v in teams.items()}
    except (ValueError, AttributeError, TypeError):
        return {}


def new_link(conn: db.Conn, tenant: db.Id, parent: db.Id) -> str:
    """Makes one sign-in link → the token. The token is `secrets.token_urlsafe(32)`; the row stores only its sha-256
    hex digest and NO phone (ADR 0164 item 8: the column is gone): `insert into parent_wa_link (tenant_id, parent_id,
    token_hash, expires_at) values (…, now() + interval '10 minutes')`. The token itself is returned, never stored,
    printed or logged. `route` calls `new_link(conn, tenant, parent)`."""
    token = secrets.token_urlsafe(32)
    conn.execute(
        "insert into parent_wa_link (tenant_id, parent_id, token_hash, expires_at) "
        "values (%s, %s, %s, now() + make_interval(mins => %s))",
        (tenant, parent, hashlib.sha256(token.encode()).hexdigest(), LINK_MINUTES),
    )
    return token


def the_class(conn: db.Conn, parent: db.Id) -> str | None:
    """The label of the parent's one class, or None. Rows of `pii.parent_class(parent)` (one per active child); when
    their set of `class_id`s is exactly one id and it is not null → `class_label(grade_code, section)` of that
    `school_class`; no row, a null class_id, or two or more ids → None."""
    rows = conn.execute("select class_id from pii.parent_class(%s)", (parent,)).fetchall()
    ids = {r["class_id"] for r in rows}
    if len(ids) != 1 or None in ids:
        return None
    c = db.one(conn, "select grade_code, section from school_class where id = %s", (ids.pop(),))
    return class_label(c["grade_code"], c["section"])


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
    3. Only when `sending_on(env)` and `env.get(SIGN_IN_ENV)` is set: `token = new_link(conn, tenant, parent)`
       and `chat.send(conversation, link_words(env[SIGN_IN_ENV], token), private=False)` — for "class" and "office"
       alike. Sending off → no link row and no message.
    → "class" when labelled, else "office"."""
    phone = ten_digits(raw_phone)
    if not phone:
        return "unknown"
    found = db.one(conn, "select pii.parent_by_phone(%s, %s) as id", (tenant, phone))
    if not found or found["id"] is None:
        return "unknown"
    parent = found["id"]
    label = the_class(conn, parent)
    if label:
        chat.set_labels(conversation, sorted(set(chat.labels(conversation)) | {label}))
        team = class_teams(env).get(label)
        if team is not None:
            chat.assign_team(conversation, team)
    if sending_on(env) and env.get(SIGN_IN_ENV):
        token = new_link(conn, tenant, parent)
        words = templates.get(conn, "sign_in_link.whatsapp", tenant)
        chat.send(conversation, link_words(env[SIGN_IN_ENV], token, words), private=False)
    return "class" if label else "office"


def link_words(url: str, token: str, template: dict[str, Any] | None = None) -> str:
    """The message the parent gets (no name): the school's template `sign_in_link.whatsapp` (ADR 0258), seeded with
    f"Open your family's page: {url}?token={token}\\nThe link works once, for {LINK_MINUTES} minutes."."""
    t = template or templates.seeded("sign_in_link.whatsapp")
    return templates.render(t, {"link": f"{url}?token={token}", "minutes": LINK_MINUTES})[1]
