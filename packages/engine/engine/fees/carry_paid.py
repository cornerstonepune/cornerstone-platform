"""`engine fees carry-paid <csv>`: the paid part of a copied school year, from the office's sheet (ADR 0177).

`engine fees carry` (ADR 0158) entered only what was still owed. This enters the rest: each paid cell of the Fee
Tracker as a `fee_charge` of the copied plan, and what was paid as one brought-forward `fee_payment` per family (route
'brought_forward', for that plan), so the year lists every family and its collected is real. The file holds names: it is made
on Nimish's Mac and never enters git or a log. Counts and sheet row numbers are printed, never a name. A second run
adds nothing."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import TypedDict

from engine.core import db

# the file's columns (other columns are ignored)
SHEET_ROW = "Sheet row"
STUDENT = "Student"
CELLS = ("OTF", "Token", "1st", "2nd")  # each amount column is followed by "<cell> paid" (yes / no)
COLUMNS = (SHEET_ROW, STUDENT, *(x for c in CELLS for x in (c, f"{c} paid")))
NOTE = (
    "{year} fee tracker, paid, sheet row {n}"  # a paid line's note: how a second run knows the child is done
)
REFERENCE = "Fee tracker AY {short}"  # short = the year label without its century: 2026-27 → 26-27
OWED_HERE = "{cell} paid on the sheet, owed here"  # a paid cell the child already owes in the plan (ADR 0177 item 1)
PAYMENT_NOTE = "brought forward from the fee tracker"


@dataclass(frozen=True)
class Row:
    """One child's row. `paid` holds the amounts of the paid cells, in CELLS order, 0 where the cell is unpaid or 0."""

    sheet_row: int
    student: str
    paid: tuple[Decimal, Decimal, Decimal, Decimal]


class Counts(TypedDict):
    rows: int  # rows read
    loaded: int  # children given paid lines by this run
    lines: int  # fee_charge rows added
    payments: int  # brought-forward fee_payment rows added (one per family)
    already: int  # children who already have a paid line in the plan: left as they are
    nothing_paid: int  # rows with no paid cell above 0: nothing written
    refused: int  # rows not loaded (an OWED_HERE entry is not a refusal)
    owed_here: int  # paid cells not charged because the child already owes that line in the plan
    paid: int  # rupees brought forward by this run


Refusal = tuple[int, str]  # (sheet row, reason): as `carry`, plus "bad paid" for a paid cell not yes or no


def read(text: str) -> tuple[list[Row], list[Refusal]]:
    """The CSV (`COLUMNS`, a BOM allowed) as rows. A missing column → ValueError("missing column: <names>"), nothing
    read. Blank rows are skipped. `Sheet row` not a whole number → (0, "bad sheet row"). Blank `Student` → "no
    student" (stripped, inner spaces collapsed as `carry`). An amount as `carry` reads one (digits, commas, blank = 0;
    else "bad amount"). A paid cell is `yes` or `no` in any case, blank = no; else "bad paid". A row's `paid` keeps an
    amount only where its paid cell is yes."""
    raise NotImplementedError


def carry_paid(
    conn: db.Conn, rows: list[Row], year_label: str, paid_on: date, *, by: str, dry_run: bool = False
) -> tuple[Counts, list[Refusal]]:
    """Load `rows` into the school's copied plan for `year_label` in one transaction (rolled back when `dry_run`, after
    the counts are read). No copied plan of that label: RuntimeError("no copied fee plan 2026-27").

    Each row, in file order:
    1. No paid amount above 0 → `nothing_paid`.
    2. The child and family exactly as `carry` finds them (same doors, same refusals).
    3. The child already has a live `fee_charge` in the plan whose note is `NOTE` for its row's sheet row, or any line
       whose note starts "<year> fee tracker, paid," → `already`, nothing written.
    4. A paid cell whose line the child already holds live in the plan (same kind and one-time code, or same instalment
       seq; red on 7 Dec, black since) is not charged: `owed_here` counts it and the returned list gets
       (sheet row, OWED_HERE with the cell's name, e.g. "Token paid on the sheet, owed here").
    5. Else one `fee_charge` per remaining paid amount, kinds and labels as `carry._lines` (one-time fee 'admission',
       Seat token seq 1, 1st seq 2, 2nd seq 3), due `paid_on` (ADR 0177: the year's start, 1-Jun-2026), note `NOTE`.
       `lines`, `paid` count them; a child with at least one line counts in `loaded`.
    After every row: one `fee_payment` per family that got lines in this run: route 'brought_forward', amount = the sum of
    those lines, `plan_id` = the plan, `paid_on`, reference `REFERENCE` (short from `year_label`), note `PAYMENT_NOTE`, recorded_by `by`.
    `payments` counts them. No name is printed or logged."""
    raise NotImplementedError
