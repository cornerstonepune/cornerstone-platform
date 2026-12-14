"""The bank's credit alert e-mails become bank lines (ADR 0231). `engine fees read-alerts` runs `run` every 15 minutes.

A message counts only when the bank's own DKIM signature on it verifies for a domain in config `fees.alerts.senders`
(item 2), and only when it reads as a credit alert in a format we know (item 3). Its line then goes through the same
tally as a statement upload: `accept_claims`, then `propose` (item 4). Counts only leave this module: never a name, an
amount or a reference."""

from collections.abc import Callable, Sequence
from datetime import datetime
from email.utils import getaddresses
from typing import Protocol, TypedDict
from zoneinfo import ZoneInfo

import dkim

from engine.core import db, settings
from engine.fees import tally

BY = tally.ALERT_BY
# What the reader asks the mailbox for: the last three days, so a missed run or a slow alert is still read, and a
# second read of the same alert is the same line (the table's unique key).
QUERY = "newer_than:3d -in:spam -in:trash"


class Mail(Protocol):
    def ids(self, query: str) -> list[str]: ...

    def raw(self, message_id: str) -> bytes: ...


class Read(TypedDict):
    skipped: str  # why nothing was read ('' when it ran)
    read: int  # messages the search found
    unsigned: int  # no signature that verifies for a domain in fees.alerts.senders
    unread: int  # signed, but not a credit alert to the school's account in a format we know
    failed: int  # a message that could not be fetched or read at all (it waits for the next run)
    new: int  # lines not held before
    already: int  # lines an earlier read or an upload already holds
    accepted: int  # parents' claims these lines accepted by themselves (ADR 0229)


Reader = Callable[
    [bytes, str], tally.BankLine | None
]  # (raw message, the school's account as the bank masks it)
DnsFunc = Callable[..., bytes | None]


def signed_by(
    raw: bytes, senders: Sequence[str], to: Sequence[str], dnsfunc: DnsFunc = dkim.get_txt
) -> str | None:
    """The domain (`d=`, lower case) of the first DKIM signature on `raw` that verifies, whose domain is one of
    `senders` (compared lower case, exact: a sub-domain is not its parent), that has no `l=` tag, whose `h=` list
    names `to`, and where every address in the message's `To` header (all To headers) is one of `to` (lower case,
    exact). None when there is none. Every `DKIM-Signature` header is tried, in order
    (`dkim.DKIM(raw).verify(idx=i, dnsfunc=dnsfunc)`); a signature that raises (a malformed header, a DNS failure)
    counts as not verifying. The From line is never read. (ADR 0231 item 2: a bank customer's own genuine alert,
    forwarded, is not the school's.) Never raises: a message dkimpy or the address parser cannot read gives None."""
    try:
        wanted = {x.lower() for x in senders}
        allowed = {x.lower() for x in to}
        d = dkim.DKIM(raw)
        addrs = [
            a.lower()
            for _, a in getaddresses(
                [v.decode("utf-8", "replace") for k, v in d.headers if k.lower() == b"to"]
            )
        ]
        if not addrs or not allowed.issuperset(addrs):
            return None
        for i in range(sum(1 for k, _ in d.headers if k.lower() == b"dkim-signature")):
            try:
                if not d.verify(idx=i, dnsfunc=dnsfunc):
                    continue
                domain = d.domain.decode("ascii").lower()
                fields = d.signature_fields
                signed = {x.strip().lower() for x in fields.get(b"h", b"").decode("ascii").split(":")}
            except Exception:
                continue
            if domain in wanted and b"l" not in fields and "to" in signed:
                return domain
    except Exception:
        return None
    return None


# The bank's credit alert formats, each built from a real alert (ADR 0231 item 3). Empty until the first sample: until
# then every alert is `unread` and creates nothing.
FORMATS: list[Reader] = []


def read_alert(raw: bytes, account: str) -> tally.BankLine | None:
    """The credit in `raw`, by the first of `FORMATS` that reads it; None when none does. A format returns None for a
    debit or an advice, for a message it does not recognise, when the school's `account` (as the bank masks it) is not
    the account credited, and when the date, the amount (> 0), or the full UTR is missing. It reads only the signed
    body, and a message with two amounts or two UTRs is None."""
    for f in FORMATS:
        line = f(raw, account)
        if line is not None:
            return line
    return None


def _skipped(cfg: object) -> str:
    """Why `fees.alerts` says nothing is read ('' when it is switched on and complete)."""
    if not isinstance(cfg, dict) or cfg.get("on") is not True:
        return "fees.alerts is not switched on"
    for key in ("senders", "to", "account"):
        v = cfg.get(key)
        if not v or (isinstance(v, str) and not v.strip()):
            return f"fees.alerts has no {key}"
    return ""


def run(
    conn: db.Conn, mail: Mail | None, *, dnsfunc: DnsFunc = dkim.get_txt, reader: Reader = read_alert
) -> Read:
    """Read the mailbox once (the school is `db.tenant_slug()`'s).

    Nothing is read, and `skipped` says why, when: config `fees.alerts` is missing, its `on` is not true, its `senders`,
    its `to` or its `account` is empty, or `mail` is None ("no mailbox token"). Otherwise every id of
    `mail.ids(QUERY)`: `signed_by(raw, senders, to, dnsfunc)` (None → `unsigned`), then `reader(raw, account)` (None →
    `unread`). One message never stops the others: whatever `mail.raw`, `signed_by` or `reader` raises for a message
    counts it `failed` and the run goes on (the exception's text is never printed: it can quote a header). The lines found go to
    `tally.store(conn, f"Bank alerts {today}", lines, 0, by=BY)` (today = `settings.school_today(conn)`, the school's clock), only when
    there is at least one: a run that finds nothing writes nothing. `new`, `already` and `accepted` come from it."""
    out: Read = {
        "skipped": "",
        "read": 0,
        "unsigned": 0,
        "unread": 0,
        "failed": 0,
        "new": 0,
        "already": 0,
        "accepted": 0,
    }
    cfg = settings.config(conn, "fees.alerts")
    out["skipped"] = _skipped(cfg) or ("no mailbox token" if mail is None else "")
    if out["skipped"] or mail is None:
        return out
    senders, to, account = cfg["senders"], cfg["to"], cfg["account"]
    found: list[tally.BankLine] = []
    for message_id in mail.ids(QUERY):
        out["read"] += 1
        try:
            raw = mail.raw(message_id)
            if signed_by(raw, senders, to, dnsfunc) is None:
                out["unsigned"] += 1
                continue
            line = reader(raw, account)
        except Exception:
            out["failed"] += 1
            continue
        if line is None:
            out["unread"] += 1
            continue
        found.append(line)
    if found:
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        got = tally.store(conn, f"Bank alerts {today}", found, 0, by=BY)
        out["new"], out["already"], out["accepted"] = got["new"], got["already"], got["accepted"]
    return out
