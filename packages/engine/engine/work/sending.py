"""Work nudges, the sending (ADR 0260 item 8): push, email and WhatsApp through the adapters the ticker hands in (fakes in
tests). Nothing here decides who is told: `nudges.py` plans, `runner.py` asks. A device, an address, a number or a task's
words is never logged or put in an error."""

import re
from collections.abc import Mapping
from typing import Any, Protocol
from urllib.parse import urlsplit

from engine.core import db
from engine.work import nudges

SITE_ENV = "TICKET_SITE_URL"  # the same settings the desk's alerts take their links from (desk/escalate.py)
SIGN_IN_ENV = "DESK_SIGN_IN_URL"


class Push(Protocol):
    @property
    def configured(self) -> bool: ...

    def send(self, device: Mapping[str, str], payload: Mapping[str, Any]) -> str: ...


class Mail(Protocol):
    @property
    def configured(self) -> bool: ...

    def send_one(self, to: str, subject: str, text: str, html: str | None = None) -> str | None: ...


class Meta(Protocol):
    @property
    def configured(self) -> bool: ...

    def send_template(
        self, to: str, name: str, header: dict | None, body: list[str] | None = None, language: str = "en"
    ) -> str: ...


class Ways:
    """What a run sends through, and the site its links open (None: no link)."""

    def __init__(self, push: Push | None, mail: Mail | None, meta: Meta | None, site: str | None):
        self.push, self.mail, self.meta, self.site = push, mail, meta, site


def site_url(env: Mapping[str, str]) -> str | None:
    """Where a link opens: `TICKET_SITE_URL`, else the origin of `DESK_SIGN_IN_URL` (as the desk's alerts); neither → None."""
    for key in (SITE_ENV, SIGN_IN_ENV):
        u = urlsplit((env.get(key) or "").strip())
        if u.scheme in ("http", "https") and u.netloc:
            return f"{u.scheme}://{u.netloc}" + (u.path.rstrip("/") if key == SITE_ENV else "")
    return None


def whatsapp_to(phone: str | None) -> str | None:
    """A stored number (+91 and ten digits) as Meta wants it; anything else → None."""
    d = re.sub(r"\D", "", phone or "")
    return d if re.fullmatch(r"91[6-9]\d{9}", d) else None


def _badge(conn: db.Conn, tenant: db.Id, staff: Any) -> int:
    """The number the app icon shows after this push; a failure to count never stops the alert."""
    try:
        with (
            conn.transaction()
        ):  # a failed count rolls back to here, never aborting the runner's own transaction
            row = conn.execute("select public.work_badge_of(%s, %s) as n", (tenant, staff)).fetchone()
        return int(row["n"] or 0) if row else 0
    except Exception:
        return 0


def send_push(
    conn: db.Conn, tenant: db.Id, ways: Ways, staff: Any, devices: Mapping[Any, list[dict]], body: dict
) -> int:
    """The alert to each of a person's devices → how many took it; a device the push service says is gone is forgotten."""
    if ways.push is None or not ways.push.configured:
        return 0
    took = 0
    badge = body if "badge" in body else {**body, "badge": _badge(conn, tenant, staff)}
    for d in devices.get(staff, []):
        got = ways.push.send(d, badge)
        if got == "sent":
            took += 1
        elif got == "gone":
            conn.execute("select public.ticket_push_gone(%s, %s)", (tenant, d["endpoint"]))
    return took


def send_mail(ways: Ways, to: str, subject: str, text: str) -> bool:
    return bool(ways.mail and ways.mail.configured and ways.mail.send_one(to, subject, text) is None)


def send_whatsapp(ways: Ways, phone: str | None, spec: Mapping[str, Any], values: Mapping[str, Any]) -> bool:
    """The approved template named in the words, its values in the order the words give → whether Meta took it."""
    to, name = whatsapp_to(phone), spec.get("whatsapp_template")
    if not (ways.meta and ways.meta.configured and to and name):
        return False
    body = [nudges.one_line(nudges.fill(p, values)) for p in spec.get("whatsapp_params", [])]
    try:
        ways.meta.send_template(to, name, None, body, spec.get("language") or "en")
        return True
    except getattr(ways.meta, "Error", Exception):
        return False
