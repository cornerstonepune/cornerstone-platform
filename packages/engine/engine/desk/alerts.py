"""Phone alerts for parent tickets (ADR 0237): who is told and what the alert says. The sending is the caller's `Push`
(adapters/push.py in the engine, a fake in tests), so this module stays inside the desk.

- A ticket opens, or reopens: those who see it (its class's staff; with no class, the desk readers).
- An escalation step: the devices of the staff holding the step's roles.
The alert says the level, the type and the class, and opens the ticket: no name, no number, no words.
"""

from collections.abc import Mapping
from typing import Any, Protocol

from engine.core import db
from engine.desk import classify


class Push(Protocol):
    @property
    def configured(self) -> bool: ...

    def send(self, device: Mapping[str, str], payload: Mapping[str, Any]) -> str: ...


def class_words(label: str | None) -> str:
    """ "class-grade-1-a" → "Grade 1 A", "class-k2-u236a" → "K2 U236A"; no class → "Office" (as the website's bell)."""
    if not label:
        return "Office"
    words = label.removeprefix("class-").split("-")
    last = len(words) - 1
    return " ".join(
        w.upper() if i == last or w.isdigit() or len(w) <= 2 else w[:1].upper() + w[1:]
        for i, w in enumerate(words)
    )


def payload(ticket: Mapping[str, Any], late: str | None = None) -> dict[str, str]:
    """The alert: "Level 2 parent ticket" (or "… late 1 h"), "Absence · Grade 1 A", the ticket's page; one per ticket."""
    title = f"Level {ticket['level']} parent ticket" + (f" late {late}" if late else "")
    kind = ticket.get("type_label") or "Not sorted yet"
    return {
        "title": title,
        "body": f"{kind} · {class_words(ticket.get('class_label'))}",
        "url": f"/children/parents?t={ticket['id']}",
        "tag": f"ticket-{ticket['id']}",
    }


def tell_new(conn: db.Conn, tenant: db.Id, ticket_id: db.Id, push: Push | None, words: str | None) -> int:
    """A ticket just opened, reopened or retyped: those who see it, and the roles its words name as well (a fee in a
    message about a child's safety: the founders, engine/desk/classify.py) → how many devices took it."""
    sent = tell(conn, tenant, ticket_id, push)
    kind = classify.classify(conn, tenant, words)
    return sent + (tell(conn, tenant, ticket_id, push, roles=list(kind.also)) if kind and kind.also else 0)


def tell(
    conn: db.Conn,
    tenant: db.Id,
    ticket_id: db.Id,
    push: Push | None,
    roles: list[str] | None = None,
    late: str | None = None,
) -> int:
    """Alerts the devices for this ticket (by `roles`; None: who sees it; empty: nobody) → how many took it. A device the push service
    says is gone is forgotten. Nothing is read when push is off."""
    if push is None or not push.configured or (roles is not None and not roles):
        return 0  # push off, or a step that names nobody (level 1): nobody is told
    t = conn.execute(
        "select t.id, t.level, t.class_label, ty.label as type_label from ticket t"
        " left join ticket_type ty on ty.tenant_id = t.tenant_id and ty.code = t.type_code"
        " where t.tenant_id = %s and t.id = %s",
        (tenant, ticket_id),
    ).fetchone()
    if t is None:
        return 0
    body = payload(t, late)
    devices = conn.execute(
        "select endpoint, p256dh, auth from public.ticket_push_targets(%s, %s, %s)",
        (tenant, ticket_id, roles),
    ).fetchall()
    sent = 0
    for d in devices:
        got = push.send(d, body)
        if got == "sent":
            sent += 1
        elif got == "gone":
            conn.execute("select public.ticket_push_gone(%s, %s)", (tenant, d["endpoint"]))
    return sent
