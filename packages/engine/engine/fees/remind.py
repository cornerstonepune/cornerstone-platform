"""`engine fees remind`: each family's fee balance due today, as a WhatsApp message to each parent (ADR 0158; day one is a
click-list the office opens from the school's phone, no WhatsApp API).

What is due today is the unpaid part of every fee year's steps (`fee_due_step`, ADR 0161) due by today, across years, a
payment clearing the oldest charge first. A
family with an open `fee_check` is held back: the office has not confirmed its lines yet. Names and phones are read for
the message only and never printed or logged; the command prints counts."""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from html import escape
from typing import TypedDict
from urllib.parse import quote, urlsplit

from engine.core import db, settings, templates
from engine.fees.charges import LIVE

COUNTRY = (
    "91"  # the school's parents' numbers are stored as ten digits (pii.parent.phone); wa.me needs the country
)


@dataclass(frozen=True)
class Line:
    """One live charge due on or before the day: the child's first name ('' for a family line), its label, amount, due."""

    child: str
    label: str
    amount: Decimal
    due_on: date
    service: str = "school"  # what it is for (`fee_service`, ADR 0296)
    left: Decimal | None = None  # what is still to pay of it


# the school's words for the two messages (ADR 0258)
REMINDER, INVOICE = "fee_reminder.whatsapp", "fee_invoice.whatsapp"
# the four things a family is charged for, in the order a message says them (ADR 0296)
SERVICES = {"school": "School fees", "transport": "Transport", "daycare": "Daycare", "clubs": "Clubs"}


@dataclass(frozen=True)
class Reminder:
    """One message to one parent of one family."""

    family_id: str
    parent_first_name: str
    phone: str  # ten digits, as stored
    due: Decimal  # what the message asks for
    text: str
    wa_link: str


@dataclass(frozen=True)
class Invoice:
    """What an invoice asks for (ADR 0335): the lines due by `upto`, of one of school, transport and care, or of all."""

    upto: date
    covers: str | None = None


class Counts(TypedDict):
    families: int  # families of the school with any fee_charge
    due: int  # families with something due today
    held: int  # of those, held back by an open fee_check
    no_phone: int  # of those not held, with no parent's phone
    messages: int  # reminders made (one per parent with a phone)
    asked: int  # the rupees asked, once per family: the families' dues added up exactly, then rounded half up


def _left(ln: Line) -> Decimal:
    return ln.amount if ln.left is None else ln.left


def _day(d: date) -> str:
    return f"{d.day} {d:%b} {d.year}"


def rupees(amount: Decimal) -> str:
    """Indian grouping, whole rupees: 1250000 → '₹12,50,000'; 75000 → '₹75,000'; 500 → '₹500'; a negative keeps its
    sign: -6500 → '-₹6,500'. Fractions are rounded half up."""
    whole = int(amount.quantize(Decimal(1), rounding=ROUND_HALF_UP))
    digits = str(abs(whole))
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ("-" if whole < 0 else "") + "₹" + ",".join([*groups, tail])


def message(
    parent_first_name: str,
    children: list[str],
    lines: list[Line],
    due: Decimal,
    pay_link: str | None = None,
    template: dict | None = None,
    invoice: bool = False,
) -> str:
    """The message, plain text, in this order (dates written as '30 Nov 2026', amounts with `rupees`):

        Hello <parent first name>,
        Greetings from Cornerstone School. This is a gentle reminder about the fees for <children joined with ', ' and
            ' and ' before the last>.                     ('... about your fees.' when there is no child)
        (empty line)
        - <child>: <label> <amount>                      one line per `lines` entry, in the given order;
                                                           a family line (child '') has no '<child>: '
        - Balance due: <due>
        - Due date: <the earliest due_on of `lines`>      left out when `lines` is empty
        (empty line)
        Please pay the balance at the earliest. If anything is unclear or you need help, just reply here and we will
            be glad to help.                              (one line)
        Warm regards,
        Cornerstone School office

    When the lines are for more than one of school fees, transport, daycare and clubs (ADR 0296), each has its lines under
    its own name, with '- <name> due: <what is left of them>' last, and an empty line after it.

    With `pay_link`, one more line 'Pay here by UPI or bank transfer: <link>' sits just before 'Warm regards,' (ADR 0227).

    An `invoice` (ADR 0335) asks for lines that may not be due yet, so each says its day and what is left of it, and the last
    line is '- To pay: <due>'; its words are the template `fee_invoice.whatsapp`.

    Lines joined with '\\n'. No other words: no 'paid so far' (the 2026-27 load holds unpaid lines only, ADR 0158;
    Nimish 7 Dec 2026); never the word 'teacher'."""
    if not children:
        about = "your fees."
    else:
        joined = children[0] if len(children) == 1 else f"{', '.join(children[:-1])} and {children[-1]}"
        about = f"the fees for {joined}."
    rows = []
    groups = [(k, [ln for ln in lines if ln.service == k]) for k in SERVICES]
    groups = [(k, of) for k, of in groups if of]
    for k, of in groups:
        if len(groups) > 1:
            rows.append(SERVICES[k])
        for ln in of:
            what = f"{ln.child}: {ln.label}" if ln.child else ln.label
            rows.append(
                f"- {what} {rupees(_left(ln))}, due {_day(ln.due_on)}"
                if invoice
                else f"- {what} {rupees(ln.amount)}"
            )
        if len(groups) > 1:
            left = sum((_left(ln) for ln in of), Decimal(0))
            rows += [f"- {SERVICES[k]} due: {rupees(left)}", ""]
    tail = [f"- To pay: {rupees(due)}" if invoice else f"- Balance due: {rupees(due)}"]
    if lines and not invoice:
        tail.append(f"- Due date: {_day(min(ln.due_on for ln in lines))}")
    values = {
        "parent": parent_first_name,
        "about": about,
        "lines": "\n".join([*rows, *tail]),
        "pay_line": f"Pay here by UPI or bank transfer: {pay_link}" if pay_link else "",
    }
    # the words are the school's template (ADR 0258), seeded with the words above; the lines and amounts are code's
    return templates.render(template or templates.seeded(INVOICE if invoice else REMINDER), values)[1]


def reminders(conn: db.Conn, *, by: str) -> tuple[list[Reminder], Counts]:
    """Every reminder of the school (`tenant.slug = db.tenant_slug()`) for today (`settings.school_today(conn)`).

    Per family with a `fee_charge` row:
    1. due = sum over the family's `fee_due_step` rows with due_on <= today of greatest(0, amount − paid) (ADR 0161:
       payments clear the oldest charge first, across years; credit on the last step never offsets another step). 0 → skip.
    2. An open `fee_check` (settled_at is null) of the family → `held`, skip.
    3. Lines: the family's live charges (`charges.LIVE`: not a reversal, nothing reverses it) due on or before today whose (plan, due_on)
       step has paid < amount, ordered by child first name, due_on, label; each child's first name through `pii.read_child(child, by)` (never
       `pii.child` with your own SQL). `children`: the first names of the distinct children (by child id) of those lines, in that order.
    4. Parents: `parent` join `pii.parent` of the family with a phone, ordered by `parent.created_at, parent.id`. None →
       `no_phone`, skip. Else one `Reminder` per parent: text = `message(parent first name, children, lines, due)`,
       wa_link = `https://wa.me/<COUNTRY><phone>?text=<urllib.parse.quote(text, safe='')>` (the shape of
       `w2_print.materials_text.whatsapp_link`, which this wing may not import).
    Writes nothing. Reminders ordered by due (largest first), then family id, then the parents' order."""
    today = settings.school_today(conn)
    rows = _dues(conn, today, only_charged=True)
    counts = Counts(families=len(rows), due=0, held=0, no_phone=0, messages=0, asked=0)
    asked = Decimal(0)
    out: list[tuple[Decimal, str, list[Reminder]]] = []
    for r in rows:
        due = max(Decimal(r["due"]), Decimal(0))
        if due == 0:
            continue
        counts["due"] += 1
        if r["held"]:
            counts["held"] += 1
            continue
        made = _family_reminders(conn, str(r["id"]), due, today, by)
        if not made:
            counts["no_phone"] += 1
            continue
        counts["messages"] += len(made)
        asked += due
        out.append((due, str(r["id"]), made))
    counts["asked"] = int(asked.quantize(Decimal(1), rounding=ROUND_HALF_UP))
    out.sort(key=lambda t: (-t[0], t[1]))
    return [m for _, _, made in out for m in made], counts


def _dues(conn: db.Conn, today: date, family: str | None = None, *, only_charged: bool = False) -> list[dict]:
    """The school's families (or one) with what each owes by `today` and whether a fee_check is open."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return conn.execute(
        "select f.id, coalesce((select sum(greatest(0, s.amount - s.paid)) from fee_due_step s"
        " where s.family_id = f.id and s.due_on <= %(d)s), 0) as due,"
        " exists (select 1 from fee_check k where k.family_id = f.id and k.settled_at is null) as held"
        " from family f where f.tenant_id = %(t)s and (%(f)s::uuid is null or f.id = %(f)s::uuid)"
        " and (not %(o)s or exists (select 1 from fee_charge c where c.family_id = f.id))",
        {"d": today, "t": tenant, "f": family, "o": only_charged},
    ).fetchall()


class FamilyReminder(TypedDict):
    state: str  # "due" | "held" | "nothing due" | "no phone"
    due: Decimal
    reminders: list[Reminder]
    pay_links: bool  # the school's `fees.pay_link` switch is on


def _site(site: str | None) -> str | None:
    """The site's address for a pay link: https, or http on a developer's own machine; trailing '/' dropped."""
    if not site:
        return None
    u = urlsplit(site)
    if not u.hostname or (
        u.scheme != "https" and not (u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1"))
    ):
        return None
    return site.rstrip("/")


def family(
    conn: db.Conn,
    family_id: str,
    *,
    by: str,
    pay_link_for: int | None = None,
    site: str | None = None,
    upto: date | None = None,
    covers: str | None = None,
) -> FamilyReminder:
    """One family's reminder as the desk asks for it: the same rules as `reminders()` (due today, held while a fee_check
    is open, one message per parent with a phone). A family that is not of this school raises LookupError.

    `pay_links` says whether config `fees.pay_link.on` is true. When it is, `pay_link_for` (the position of one reminder)
    and an https `site` make that parent's pay link (`pii.office_pay_link`, or `pii.office_invoice_link` for an invoice;
    only the token's sha-256 is kept) and that parent's text and wa_link carry `<site>/pay/<token>`. The token is never
    logged or returned apart from the message.

    `upto` makes it an invoice (ADR 0335): what is left of every line due by that day, due yet or not, of one of school,
    transport and care alone when `covers` says so. The link keeps both, so the pay page asks for the same lines."""
    today = settings.school_today(conn)
    switch = settings.config(conn, "fees.pay_link", {})
    on = isinstance(switch, dict) and switch.get("on") is True  # only a JSON true, as the database reads it
    found = _dues(conn, today, family_id)
    if not found:
        raise LookupError(family_id)
    asked = Invoice(max(upto, today), covers) if upto else None
    due = max(Decimal(found[0]["due"]), Decimal(0))
    if asked:
        due = sum((_left(ln) for ln in _lines(conn, family_id, asked.upto, by, asked.covers)[1]), Decimal(0))
    if due == 0:
        return FamilyReminder(state="nothing due", due=due, reminders=[], pay_links=on)
    if found[0]["held"]:
        return FamilyReminder(state="held", due=due, reminders=[], pay_links=on)
    base = _site(site) if on and pay_link_for is not None else None
    made = _family_reminders(conn, family_id, due, today, by, link_for=pay_link_for, site=base, asked=asked)
    return FamilyReminder(state="due" if made else "no phone", due=due, reminders=made, pay_links=on)


def _family_reminders(
    conn: db.Conn,
    family: str,
    due: Decimal,
    today: date,
    by: str,
    *,
    link_for: int | None = None,
    site: str | None = None,
    asked: Invoice | None = None,
) -> list[Reminder]:
    parents = conn.execute(
        "select p.id, p.tenant_id, pp.first_name, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id"
        " where p.family_id = %s and pp.phone is not null and pp.phone <> '' order by p.created_at, p.id",
        (family,),
    ).fetchall()
    if not parents:
        return []
    ids, lines = _lines(conn, family, asked.upto if asked else today, by, asked.covers if asked else None)
    children = [
        first for _, first in dict.fromkeys((i, ln.child) for i, ln in zip(ids, lines) if i is not None)
    ]
    words = templates.get(conn, INVOICE if asked else REMINDER, parents[0]["tenant_id"])
    made = []
    for i, p in enumerate(parents):
        link = None
        if site and i == link_for:
            token = secrets.token_urlsafe(32)
            made_for = (p["tenant_id"], p["id"], hashlib.sha256(token.encode()).hexdigest(), by)
            if asked:
                conn.execute(
                    "select pii.office_invoice_link(%s, %s, %s, %s, %s, %s)",
                    (*made_for, asked.upto, asked.covers),
                )
            else:
                conn.execute("select pii.office_pay_link(%s, %s, %s, %s)", made_for)
            link = f"{site}/pay/{token}"
        text = message(p["first_name"], children, lines, due, link, words, invoice=asked is not None)
        link = f"https://wa.me/{COUNTRY}{p['phone']}?text={quote(text, safe='')}"
        made.append(Reminder(family, p["first_name"], p["phone"], due, text, link))
    return made


def _lines(
    conn: db.Conn, family: str, today: date, by: str, covers: str | None = None
) -> tuple[list[object], list[Line]]:
    got = conn.execute(
        "select c.child_id, c.label, c.amount, c.due_on, s.service, s.left_to_pay from fee_charge c"
        " join fee_lines_left('infinity', %s) s on s.charge_id = c.id and s.left_to_pay > 0"
        " where c.family_id = %s and c.due_on <= %s and (%s::text is null or fee_covers(s.service) = %s)"
        + LIVE,
        (family, family, today, covers, covers),
    ).fetchall()
    first: dict[object, str] = {}
    for g in got:
        cid = g["child_id"]
        if cid is not None and cid not in first:
            first[cid] = db.one(conn, "select * from pii.read_child(%s, %s)", (cid, by))["first_name"]
    pairs = sorted(
        (
            (
                g["child_id"],
                Line(
                    first.get(g["child_id"], ""),
                    g["label"],
                    g["amount"],
                    g["due_on"],
                    g["service"],
                    g["left_to_pay"],
                ),
            )
            for g in got
        ),
        key=lambda t: (t[1].child, t[1].due_on, t[1].label),
    )
    return [i for i, _ in pairs], [ln for _, ln in pairs]


def click_list(items: list[Reminder], day: date) -> str:
    """A self-contained HTML page (no script, no outside link but the wa.me links) titled 'Fee reminders, <day as
    8 Dec 2026>': one table row per reminder, in the given order, with the parent's first name, the phone, the amount
    due (`rupees`) and an 'Open WhatsApp' link (`href` = wa_link, `target="_blank"`). Every text is HTML-escaped. The
    page is for the office's computer only; it is written outside the repository and never logged."""
    rows = "".join(
        f"<tr><td>{escape(r.parent_first_name)}</td><td>{escape(r.phone)}</td><td>{rupees(r.due)}</td>"
        f'<td><a href="{escape(r.wa_link)}" target="_blank">Open WhatsApp</a></td></tr>'
        for r in items
    )
    title = f"Fee reminders, {_day(day)}"
    return (
        f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{title}</title></head><body>'
        f"<h1>{title}</h1><table><tr><th>Parent</th><th>Phone</th><th>Due</th><th></th></tr>{rows}</table></body></html>"
    )
