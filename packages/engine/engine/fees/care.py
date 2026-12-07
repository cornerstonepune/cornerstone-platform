"""SO-care, the office's side (ADRs 0157, 0159): a month of daycare bookings, one row per child, for the office's desk
and the daycare staff's list. Reads only. The money rules are the database's (`care_book`, `pii.parent_book_care`,
`pii.parent_claim_payment`, `payment_claim_decide`): nothing here books, charges or pays.

No names: a row carries the child's id; the site reads names through `pii.read_child`. A standing version: the latest
of its child and month (no version supersedes it)."""

from datetime import date, time
from decimal import Decimal
from typing import Literal, TypedDict

from engine.core import db

Payment = Literal["Paid", "Checking", "Not paid"]


class Slot(TypedDict):
    weekday: int  # ISO: Monday 1 .. Friday 5
    starts_at: time
    ends_at: time


class BookingRow(TypedDict):
    child_id: str
    campus: str  # the campus's name
    week: str  # week_text() of the version's slots
    hours_a_day: Decimal
    fee: Decimal
    payment: Payment


class Month(TypedDict):
    month: str  # YYYY-MM
    rows: list[BookingRow]
    not_rebooked: list[str]  # child ids


def week_text(slots: list[Slot]) -> str:
    """A version's week in the office's words. Pure. Per weekday, its ranges in start order: the day's span is (first
    start, last end) and its breaks the gaps between consecutive ranges. Weekdays with the same span are one group,
    written `<days> <start>–<end>`; then weekdays with the same breaks (only days that have any) are one group, written
    `<days> break <start>–<end>` (several breaks of one day joined with " and "). Groups are in order of their first
    weekday, spans before breaks, joined with ", ".
    Days: a run of three or more consecutive weekdays is `Mon–Wed`; otherwise days are joined with "/" (`Tue/Thu`,
    `Mon/Tue`); a mix is both (`Mon–Wed/Fri`). Times: 12-hour clock without am/pm, minutes only when not :00
    (13:30 → `1:30`, 15:00 → `3`, 09:30 → `9:30`, 12:00 → `12`). The dash is "–" (U+2013). No slots → "".
    Riya's January: Mon/Wed/Fri 13:30–17:30, Tue/Thu 13:30–15:00 and 16:00–17:30 → "Mon–Fri 1:30–5:30, Tue/Thu break 3–4"."""
    raise NotImplementedError


def month(conn: db.Conn, tenant: db.Id, first: date) -> Month:
    """The month (`first` is its 1st) at school `tenant`: one row per child whose standing version for the month is
    `booked`, in order of campus name, then child id; and `not_rebooked`, the children (sorted ids) whose standing
    version for the month before is `booked` and who have no standing `booked` version this month.
    A row: `campus.name`, `week_text()` of the version's `care_booking_slot` rows, the version's `hours_a_day` and `fee`,
    and `payment`, worked out for the version's live service line (`fee_charge.care_booking_id` = the version,
    kind 'service', no row reverses it):
      * "Paid" when the family's payments cover it oldest first: take the family's live lines (every `fee_charge` of
        the family that is not a reversal and that no row reverses), in order of `due_on`, `created_at`, `id`; the line
        is paid when the running sum up to and including it is at most the family's `fee_account.paid`;
      * else "Checking" when the family has a `pii.payment_claim` with status 'submitted';
      * else "Not paid"."""
    raise NotImplementedError


def check_charged(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Every child-month's live daycare charge matches its standing version: for each child and month with a
    `care_booking`, the live service lines (kind 'service', `care_booking_id` any version of that child and month, no
    row reverses them) are exactly one, on the standing version, of its `fee`, when that version is 'booked'; none
    when it is 'cancelled'. → `PASS care-charged: <n> bookings each charged its fee once, <c> cancelled with none` or
    `FAIL care-charged: <k> of <m> child-months charged wrong` (counts only). No booking at the school at all:
    `FAIL care-charged: no daycare booking yet` (an empty database never passes for done)."""
    raise NotImplementedError


def check_claims(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Every accepted `pii.payment_claim` has its `fee_payment` of the claim's family, route 'transfer', with the
    claim's reference; no submitted or rejected claim has one. → `PASS claims-paid-once: <a> accepted claims each one
    payment, <r> rejected, <s> waiting` or `FAIL claims-paid-once: <k> claims wrong` (counts only, never a reference). No accepted or rejected claim at the
    school: `FAIL claims-paid-once: no claim decided yet`."""
    raise NotImplementedError
