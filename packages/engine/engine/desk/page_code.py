"""A parent's second phone (ADR 0299). The parent's lasting link opens on the first phone; on another, the sign-in page
shows a six-digit code and a ready-written WhatsApp message (apps/web/lib/page-link.ts `codeChat`). That message, coming
from the parent's own number, confirms the phone that asked. Nothing here logs a number, a code or a parent's words."""

import logging
import re
from typing import Any, Protocol

from engine.core import db
from engine.desk import router

log = logging.getLogger(__name__)


class Chat(Protocol):
    """What this needs of Chatwoot (engine/adapters/chatwoot.py's `Chatwoot`)."""

    def set_status(self, conversation: int, status: str) -> None: ...


WORDS = re.compile(r"\bmy family.s page on this phone too\b.*\bcode\s*(\d{6})\b", re.I | re.S)


def code_in(words: str | None) -> str | None:
    """The six digits when these are the message the page wrote, else None."""
    m = WORDS.search(words or "")
    return m.group(1) if m else None


def sent_from(event: dict[str, Any]) -> str | None:
    """The ten digits WhatsApp itself says the message came from: the conversation's `contact_inbox.source_id`. Not the
    contact's `phone_number`, which staff can edit in Chatwoot. No such id → None, and nothing is confirmed."""
    conv = event.get("conversation")
    inbox = conv.get("contact_inbox") if isinstance(conv, dict) else None
    source = inbox.get("source_id") if isinstance(inbox, dict) else None
    return router.ten_digits(source) if isinstance(source, str) else None


def confirm(conn: db.Conn, tenant: db.Id, event: dict[str, Any], words: str | None) -> bool:
    """Whether this message confirmed a waiting phone of the sender's own link (`pii.confirm_page_link`)."""
    code, phone = code_in(words), sent_from(event)
    log.info("a parent's message: WhatsApp's own number %s", "read" if phone else "missing")
    if code is None or phone is None:
        return False
    return db.one(conn, "select pii.confirm_page_link(%s, %s, %s) as ok", (tenant, phone, code))["ok"]


def arrived(
    conn: db.Conn, tenant: db.Id, chat: Chat, conversation: int, event: dict[str, Any], words: str | None
) -> bool:
    """`confirm`, and the chat is closed: it asks nobody anything, so it opens no ticket. Chatwoot failing to close it
    never undoes the parent's sign-in."""
    if not confirm(conn, tenant, event, words):
        return False
    try:
        chat.set_status(conversation, "resolved")
    except Exception:  # the adapter's own error: the desk wing does not import adapters
        log.warning("a confirmed phone's chat was left open")
    return True
