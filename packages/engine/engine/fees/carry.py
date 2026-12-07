"""`engine fees carry <csv>`: a school year's balances copied in from the office's sheet, as what is still owed (ADR 0158).

The file is the checked dues list made from the fee tracker (one row per child, made on Nimish's Mac; it holds names, so it
never enters git or a log). Only unpaid lines become `fee_charge` rows, in the year's copied plan (`fee_plan.rules =
'copied'`); nothing paid is invented as a `fee_payment`. A row the sheet disagrees with itself on is loaded with an open
`fee_check`, which keeps the family out of the balance reminder until the office settles it on the fee desk (ADR 0158
item 8). A second run adds nothing for a child already loaded. Counts and sheet row numbers are printed, never a name."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import TypedDict

from engine.core import db

# the file's columns, as the dues list names them (other columns are ignored)
SHEET_ROW = "Sheet row"
STUDENT = "Student"
OTF = "OTF owed"
TOKEN = "Token owed"
FIRST = "1st inst owed"
SECOND = "2nd inst owed"
PENDING = "School fee owed (Pending)"
TRANSPORT = "Transport owed"
CHECK = "Check with Karthik"
COLUMNS = (SHEET_ROW, STUDENT, OTF, TOKEN, FIRST, SECOND, PENDING, TRANSPORT, CHECK)


@dataclass(frozen=True)
class Row:
    """One child's row of the dues list. Amounts are whole rupees, 0 when nothing is owed."""

    sheet_row: int
    student: str
    otf: Decimal
    token: Decimal
    first: Decimal
    second: Decimal
    pending: Decimal
    transport: Decimal
    check: str  # the sheet's own disagreement, in words; "" when none


@dataclass(frozen=True)
class Due:
    """The due date each kind of line is given (Nimish's dates for the year; the sheet has none)."""

    token: date  # the seat token, and the one-time fee
    first: date
    second: date
    transport: date


class Counts(TypedDict):
    rows: int  # rows read
    loaded: int  # children given lines by this run
    lines: int  # fee_charge rows added
    checks: int  # fee_check rows opened
    already: int  # children who already have a live line or an open check in the plan: left as they are
    nothing_owed: int  # rows whose amounts are all 0: nothing written
    refused: int  # rows not loaded (see the refusals)
    owed: int  # the rupees added by this run


Refusal = tuple[
    int, str
]  # (sheet row, reason): reasons are "no student", "bad amount", "no child of that name",
# "<n> children of that name", "not in a family"


def read(text: str) -> tuple[list[Row], list[Refusal]]:
    """The dues list's CSV text (a header row with at least `COLUMNS`, any order; a BOM is allowed) → its rows, and
    the rows refused before any database read. A missing column: ValueError naming it.

    A row whose cells are all blank is skipped (a sheet's trailing lines). A `Sheet row` that is not a whole number
    refuses the row as (0, "bad sheet row"). An amount cell is ASCII digits (`[0-9]+`), with or without thousands
    commas, or blank (= 0); anything else (a fraction, a negative, text, `#N/A`, another script's digits) refuses the
    row as "bad amount". A blank `Student` refuses it as "no student". `Student` and `Check with Karthik` are
    stripped; inner runs of spaces in `Student` become one."""
    raise NotImplementedError


def carry(
    conn: db.Conn, rows: list[Row], year_label: str, due: Due, *, by: str, dry_run: bool = False
) -> tuple[Counts, list[Refusal]]:
    """Load `rows` into the school's copied plan for `year_label`, in one transaction (`with conn.transaction()`;
    rolled back when `dry_run`, after the counts are read). The school is `tenant.slug = db.tenant_slug()`. No
    `fee_plan` of that label with `rules = 'copied'`: RuntimeError("no copied fee plan 2026-27"), nothing read.

    Each row, in file order:
    1. All six amounts 0 (Pending included) → `nothing_owed`, nothing read or written.
    2. The child: `select * from pii.find_children(%s, %s, %s)` (school, the row's `Student`, `by`), then each
       candidate's name through `pii.read_child(%s, %s)` (child, `by`); a candidate matches when
       `first_name + ' ' + last_name`, stripped, inner spaces collapsed and lower-cased, equals the `Student` the same
       way. None → refused "no child of that name"; two or more → refused "<n> children of that name". Never read
       `pii.child` with your own SQL. The family is the child's `family_child` row of this school (none → refused
       "not in a family"; two or more → refused "in two families").
    3. A child with any `fee_charge` row in this plan (live, reversed or a reversal) or any `fee_check` in this plan (open
       or settled) → `already`, nothing written: once loaded, the office's corrections on the fee desk are the record,
       and a second run of the file never charges again what the office reversed.
    4. Else one `fee_charge` per non-zero amount (tenant, plan, family, child, recorded_by = `by`, note = "<year> fee
       tracker, sheet row <n>"):
       - one-time fee: kind 'one_time', one_time_code 'admission', label 'One-time fee', due `due.token`;
       - seat token: kind 'instalment', instalment_seq 1, label 'Seat token', due `due.token`;
       - 1st: kind 'instalment', seq 2, label '1st instalment', due `due.first`;
       - 2nd: kind 'instalment', seq 3, label '2nd instalment', due `due.second`;
       - transport: kind 'service', service 'transport', label 'Transport <year>', due `due.transport`.
       `lines` and `owed` count them; the child counts once in `loaded`.
    5. A `fee_check` (tenant, plan, family, child, raised_by = `by`) is opened when the row's `check` is not empty or
       when one-time + token + 1st + 2nd differs from `pending`; the lines are loaded either way (a row with Pending
       but no line gets the check alone, and counts in `loaded`). The reason is fixed words and numbers only, never the
       sheet's own note (it may name people): "lines <sum>, Pending <pending> (sheet row <n>)" when they differ, else
       "flagged on the sheet (sheet row <n>)".
    `refused` counts the refusals passed back (these and none from `read`). Print nothing; no name in a log."""
    raise NotImplementedError
