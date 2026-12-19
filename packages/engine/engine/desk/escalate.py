"""The escalation tick (ADR 0233 items 7-9): who is told when a parent's message has waited past its deadline, and the
quiet low tickets that close themselves.

`tick(conn, tenant, now, mail)`, run every minute by the engine's background ticker (engine/api/routes/desk.py) or by
hand (`engine desk tick`):

1. Prices the open tickets that have no deadline yet (`tickets.price_open`).
2. For every open ticket nobody has replied to and whose `reply_due` has passed, works out the step it is at:
   1 + floor(late / repeat_minutes), never past the level's `max_reminders` (a level with no repeat has step 1 only;
   ADR 0246). `late` counts on the level's own clock: on a 'school' level a night, a weekend or a holiday adds no
   minutes, so nobody is reminded at 2 a.m. and a forgotten ticket stops reminding after its last step. Each step not yet in the
   ticket's story is recorded once ('escalated', unique per ticket and step), so a second tick the same minute does
   nothing. Only the step the ticket is at now is emailed (to the staff who hold the level's escalation roles and its
   owner role today, through the logged door `pii.ticket_alert_emails`); a step passed while the engine was off is
   recorded with no email, so a restart never sends a pile of old alerts.
3. Closes an open ticket of a level with `auto_close_days` whose last event is older than that (an escalation is the
   engine's own, not the ticket's life): 'resolved' by 'engine'.

The email names no parent and no child and quotes no words: the level, the type, the class, how late, and a link.
`mail` is anything with `send(to, subject, body) -> int` (engine/adapters/mail.py's `Mail`; this wing never imports an
adapter): how many were sent, 0 when email is off. Nothing here logs a name, an address or a parent's words.
"""

import datetime as dt
import logging
from collections.abc import Mapping
from typing import Any, Protocol
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import psycopg

from engine.core import db, settings, templates
from engine.desk import alerts, clock, tickets

log = logging.getLogger("engine.desk.tick")
SITE_ENV = "TICKET_SITE_URL"  # https://<site>: where the link in an alert opens
SIGN_IN_ENV = "DESK_SIGN_IN_URL"  # the desk's sign-in page: its origin is the site, when SITE_ENV is not set


class Mail(Protocol):
    """What the tick needs to send an alert (engine/adapters/mail.py's `Mail`)."""

    @property
    def configured(self) -> bool: ...

    def send(self, to: list[str], subject: str, body: str) -> int: ...


def site_url(env: Mapping[str, str]) -> str | None:
    """The site an alert's link opens: `TICKET_SITE_URL` (no trailing slash), else the origin of `DESK_SIGN_IN_URL`;
    neither set (or not a web address) → None, and the alert has no link."""
    own = urlsplit((env.get(SITE_ENV) or "").strip())
    if own.scheme in ("http", "https") and own.netloc:
        return f"{own.scheme}://{own.netloc}{own.path.rstrip('/')}"
    sign_in = urlsplit((env.get(SIGN_IN_ENV) or "").strip())
    if sign_in.scheme in ("http", "https") and sign_in.netloc:
        return f"{sign_in.scheme}://{sign_in.netloc}"
    return None


def late_words(minutes: int) -> str:
    """How late, as the alert says it: 45 → "45 min", 80 → "1 h 20 min", 120 → "2 h", 1500 → "1 day 1 h"."""
    if minutes < 60:
        return f"{max(minutes, 0)} min"
    hours, mins = divmod(minutes, 60)
    days, hours = divmod(hours, 24)
    parts = [f"{days} day{'s' if days > 1 else ''}" if days else "", f"{hours} h" if hours else ""]
    if mins and not days:
        parts.append(f"{mins} min")
    return " ".join(p for p in parts if p)


def class_words(label: str | None) -> str:
    """ "class-k2-f" → "K2 F"; no label → "the office's"."""
    return label.removeprefix("class-").replace("-", " ").upper() if label else "the office's"


def alert(
    ticket: dict[str, Any], late_min: int, step: int, site: str | None, template: dict[str, Any] | None = None
) -> tuple[str, str]:
    """The subject and body of one alert: level, type, class, how late, which reminder, a link; no name, no words. The
    words are the school's template `ticket_late.email` (ADR 0258); the seeded one when none is given."""
    t = template or templates.seeded("ticket_late.email")
    values = {
        "level": ticket["level"],
        "level_label": ticket["level_label"],
        "late": late_words(late_min),
        "type": ticket["type_label"] or "not sorted yet",
        "class_name": class_words(ticket["class_label"]),
        "step": step,
        "open_line": f"Open it: {site}/children/parents?t={ticket['id']}" if site else "",
    }
    subject, body = templates.render(t, values)
    return subject or "", body


def _recipients(conn: db.Conn, tenant: db.Id, roles: list[str]) -> list[str]:
    if not roles:
        return []
    rows = conn.execute("select email from pii.ticket_alert_emails(%s, %s)", (tenant, roles)).fetchall()
    return [r["email"] for r in rows]


def _steps(late_min: float, repeat: int | None, most: int | None = None) -> int:
    """The step a ticket `late_min` minutes late is at: 1, then one more each `repeat` minutes, never past `most`."""
    step = 1 if not repeat else 1 + int(late_min // repeat)
    return min(step, most) if most else step


def _late_on_clock(conn: db.Conn, tenant: db.Id, t: dict[str, Any], now: dt.datetime) -> float:
    """Minutes late that count for a reminder: on a 'school' level only school minutes (ADR 0246)."""
    if t.get("clock") != "school":
        return (now - t["reply_due"]).total_seconds() / 60
    here = tickets.zone(conn, tenant)
    hours = settings.config(conn, "tickets.school_hours", None, tenant)
    shut = tickets.closed_days(conn, tenant, t["reply_due"].astimezone(ZoneInfo(here)).date())
    return clock.open_minutes(t["reply_due"], now, "school", hours, shut, here)


def _escalate(
    conn: db.Conn,
    tenant: db.Id,
    t: dict[str, Any],
    now: dt.datetime,
    mail: Mail,
    site: str | None,
    push: alerts.Push | None = None,
) -> int:
    """One late ticket: records each step of its current deadline it is at and has not recorded; emails the current
    one → emails sent. Steps count per deadline: after a reply and a new wait, reminders start again from step 1."""
    late_min = (now - t["reply_due"]).total_seconds() / 60
    now_step = _steps(_late_on_clock(conn, tenant, t, now), t["repeat_minutes"], t.get("max_reminders"))
    have = {
        r["step"]
        for r in conn.execute(
            "select step from ticket_event where ticket_id = %s and kind = 'escalated' and due = %s",
            (t["id"], t["reply_due"]),
        ).fetchall()
    }
    sent = 0
    for step in (s for s in range(1, now_step + 1) if s not in have):
        n = 0
        note = None if step == now_step else "passed while the engine was off"
        if step == now_step:
            roles = list(t["escalate_roles"] or [])
            if t["owner_role"] and t["owner_role"] not in roles:
                roles.append(t["owner_role"])
            to = _recipients(conn, tenant, roles)
            if to:
                subject, body = alert(
                    t, int(late_min), step, site, templates.get(conn, "ticket_late.email", tenant)
                )
                n = mail.send(to, subject, body)
                if n == 0 and mail.configured:
                    note = "the email could not be sent"
            # the same people's phones, when they turned alerts on (ADR 0237)
            try:
                with conn.transaction():  # a failed alert never stops the step being recorded
                    alerts.tell(conn, tenant, t["id"], push, roles, late_words(int(late_min)))
            except psycopg.Error:
                log.warning("a ticket's phone alert was not sent")
        tickets.event(
            conn, tenant, t["id"], "escalated", tickets.ENGINE, step=step, sent_to=n, note=note,
            due=t["reply_due"], at=now,
        )  # fmt: skip
        sent += n
    return sent


def tick(
    conn: db.Conn,
    tenant: db.Id,
    now: dt.datetime,
    mail: Mail,
    site: str | None = None,
    push: alerts.Push | None = None,
) -> dict[str, int]:
    """One pass (see the module's words) → {"priced", "escalated" (steps recorded), "emails", "closed"}. A ticket the
    database refuses is skipped and said on the log by count only; the others go on."""
    priced = tickets.price_open(conn, tenant)
    late = conn.execute(
        "select t.id, t.level, t.class_label, t.reply_due, ty.label as type_label, l.label as level_label,"
        # a type's own owner and escalation (ADR 0263) hold while the ticket sits at its type's level or lower
        " case when t.level <= ty.level then coalesce(ty.owner_role, l.owner_role) else l.owner_role end as owner_role,"
        " case when t.level <= ty.level then coalesce(ty.escalate_roles, l.escalate_roles) else l.escalate_roles end"
        "   as escalate_roles,"
        " l.repeat_minutes, l.max_reminders, l.clock"
        " from ticket t join ticket_level l on l.tenant_id = t.tenant_id and l.level = t.level"
        " left join ticket_type ty on ty.tenant_id = t.tenant_id and ty.code = t.type_code"
        " where t.tenant_id = %s and t.state = 'open' and t.replied_at is null and t.reply_due <= %s"
        " order by t.reply_due, t.id",
        (tenant, now),
    ).fetchall()
    escalated = emails = 0
    for t in late:
        try:
            with conn.transaction():
                before = conn.execute(
                    "select count(*) as n from ticket_event where ticket_id = %s and kind = 'escalated'",
                    (t["id"],),
                ).fetchone()
                emails += _escalate(conn, tenant, t, now, mail, site, push)
                after = conn.execute(
                    "select count(*) as n from ticket_event where ticket_id = %s and kind = 'escalated'",
                    (t["id"],),
                ).fetchone()
                escalated += (after["n"] if after else 0) - (before["n"] if before else 0)
        except psycopg.Error:
            log.warning("a ticket's escalation was not recorded")
    closing = conn.execute(
        "select t.id from ticket t join ticket_level l on l.tenant_id = t.tenant_id and l.level = t.level"
        " where t.tenant_id = %s and t.state = 'open' and l.auto_close_days is not null"
        " and coalesce((select max(e.at) from ticket_event e where e.ticket_id = t.id and e.kind <> 'escalated'), t.opened_at)"
        "     < %s - make_interval(days => l.auto_close_days)",
        (tenant, now),
    ).fetchall()
    for t in closing:
        conn.execute(
            "update ticket set state = 'resolved', resolved_at = %s, updated_at = now() where id = %s and state = 'open'",
            (now, t["id"]),
        )
        tickets.event(
            conn, tenant, t["id"], "resolved", tickets.ENGINE, note="closed by itself, quiet for days", at=now
        )
    return {"priced": priced, "escalated": escalated, "emails": emails, "closed": len(closing)}
