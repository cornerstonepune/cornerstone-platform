"""`engine fees remind`: each family's fee balance due today, as a WhatsApp message to each parent (ADR 0158; day one is a
click-list the office opens from the school's phone, no WhatsApp API).

What is due is the fee desk's own rule (`apps/web/app/(app)/setup/fees/[family]/data.ts`, `overdue`): every charge row of
the family due on or before today (reversals and benefits included), less every standing payment, never below 0. A
family with an open `fee_check` is held back: the office has not confirmed its lines yet. Names and phones are read for
the message only and never printed or logged; the command prints counts."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import TypedDict

from engine.core import db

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


@dataclass(frozen=True)
class Reminder:
    """One message to one parent of one family."""

    family_id: str
    parent_first_name: str
    phone: str  # ten digits, as stored
    due: Decimal  # what the message asks for
    text: str
    wa_link: str


class Counts(TypedDict):
    families: int  # families of the school with any fee_charge
    due: int  # families with something due today
    held: int  # of those, held back by an open fee_check
    no_phone: int  # of those not held, with no parent's phone
    messages: int  # reminders made (one per parent with a phone)
    asked: int  # the rupees asked, once per family: the families' dues added up exactly, then rounded half up


def rupees(amount: Decimal) -> str:
    """Indian grouping, whole rupees: 1250000 → '₹12,50,000'; 75000 → '₹75,000'; 500 → '₹500'; a negative keeps its
    sign: -6500 → '-₹6,500'. Fractions are rounded half up."""
    raise NotImplementedError


def message(
    parent_first_name: str, children: list[str], lines: list[Line], paid: Decimal, due: Decimal, day: date
) -> str:
    """The message, plain text, in this order (`day` written as '8 Dec 2026', amounts with `rupees`):

        Dear <parent first name>,
        Fees due for <children joined with ', ' and ' and ' before the last> as of <day>:
                                                           ('Fees due as of <day>:' when there is no child)
        - <child>: <label> <amount> (due <due_on>)        one line per `lines` entry, in the given order;
                                                           a family line (child '') has no '<child>: '
        Paid so far: <paid>                               only when paid > 0
        Balance due now: <due>
        Please pay by bank transfer or at the school office, and reply here with the payment reference.
        Cornerstone School office

    Lines joined with '\\n'. No other words; never the word 'teacher'."""
    raise NotImplementedError


def reminders(conn: db.Conn, *, by: str) -> tuple[list[Reminder], Counts]:
    """Every reminder of the school (`tenant.slug = db.tenant_slug()`) for today (`settings.school_today(conn)`).

    Per family with a `fee_charge` row:
    1. due = sum(fee_charge.amount where due_on <= today) − sum(fee_payment.amount), floored at 0 (all of the family's
       rows, every plan; reversal rows count, a reversed payment's reversal counts). 0 → skip.
    2. An open `fee_check` (settled_at is null) of the family → `held`, skip.
    3. Lines: the family's live charges (`charges.LIVE`: not a reversal, nothing reverses it) due on or before today,
       ordered by child first name, due_on, label; each child's first name through `pii.read_child(child, by)` (never
       `pii.child` with your own SQL). `children`: the first names of the distinct children (by child id) of those lines, in that order.
    4. Parents: `parent` join `pii.parent` of the family with a phone, ordered by `parent.created_at, parent.id`. None →
       `no_phone`, skip. Else one `Reminder` per parent: text = `message(...)` with paid = the family's standing
       payments (sum of fee_payment.amount), wa_link = `https://wa.me/<COUNTRY><phone>?text=<urllib.parse.quote(text, safe='')>` (the shape of
       `w2_print.materials_text.whatsapp_link`, which this wing may not import).
    Writes nothing. Reminders ordered by due (largest first), then family id, then the parents' order."""
    raise NotImplementedError


def click_list(items: list[Reminder], day: date) -> str:
    """A self-contained HTML page (no script, no outside link but the wa.me links) titled 'Fee reminders, <day as
    8 Dec 2026>': one table row per reminder, in the given order, with the parent's first name, the phone, the amount
    due (`rupees`) and an 'Open WhatsApp' link (`href` = wa_link, `target="_blank"`). Every text is HTML-escaped. The
    page is for the office's computer only; it is written outside the repository and never logged."""
    raise NotImplementedError
