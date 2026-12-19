"""Which type a parent's message is (ADR 0263): the school's own words for each type, never a model and never code.

Each active `ticket_type` row carries `words`, regular expressions (Python's, `\\b` a word edge) matched without case
against the message. Of the types that match, the most serious level wins (an injury beats an absence); at one level, the
type listed first (`ord`). A type that `keeps_private` (fees) wins over every other, at the most serious level matched,
so a fee message never reaches the class however it is worded. No match → None, and the ticket keeps the chat's label, else the school's usual level.

The rules came from 5,446 parent conversations (June 2025 to December 2026). The words are read here only to sort; they
are never stored, logged or returned.
"""

import re
from dataclasses import dataclass, replace

from engine.core import db


@dataclass(frozen=True)
class Kind:
    code: str
    level: int
    ord: int
    private: bool
    patterns: tuple[re.Pattern[str], ...]


def compile_words(words: list[str] | None) -> tuple[re.Pattern[str], ...]:
    """The row's words as patterns; one the school mistyped is skipped, never an error for the parent's message."""
    out = []
    for w in words or []:
        try:
            out.append(re.compile(w, re.IGNORECASE))
        except re.error:
            continue
    return tuple(out)


def kinds(conn: db.Conn, tenant: db.Id) -> list[Kind]:
    """The school's active types that have words, in the order they are judged."""
    rows = conn.execute(
        "select code, level, ord, keeps_private as private, words from ticket_type where tenant_id = %s and active and cardinality(words) > 0",
        (tenant,),
    ).fetchall()
    return [Kind(r["code"], r["level"], r["ord"], r["private"], compile_words(r["words"])) for r in rows]


def pick(types: list[Kind], text: str | None) -> Kind | None:
    """The type for these words (see the module's words), or None."""
    if not text or not text.strip():
        return None
    hits = [k for k in types if any(p.search(text) for p in k.patterns)]
    if not hits:
        return None
    top = min(hits, key=lambda k: (-k.level, k.ord, k.code))
    private = [k for k in hits if k.private]
    if not private:
        return top
    return replace(min(private, key=lambda k: (-k.level, k.ord, k.code)), level=top.level)


def said(event_body: dict) -> str | None:
    """The words of a Chatwoot message event, only to sort it; None when it carries none."""
    words = event_body.get("content")
    return words if isinstance(words, str) else None


def classify(conn: db.Conn, tenant: db.Id, text: str | None) -> Kind | None:
    return pick(kinds(conn, tenant), text)
