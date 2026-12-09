"""`engine fees carry-paid <csv>`: the paid part of a copied school year, from the office's sheet (ADR 0177).

`engine fees carry` (ADR 0158) entered only what was still owed. This enters the rest: each paid cell of the Fee
Tracker as a `fee_charge` of the copied plan, and what was paid as one brought-forward `fee_payment` per family (route
'brought_forward', for that plan), so the year lists every family and its collected is real. The file holds names: it is made
on Nimish's Mac and never enters git or a log. Counts and sheet row numbers are printed, never a name. A second run
adds nothing."""

import csv
import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import TypedDict

import psycopg

from engine.core import db
from engine.fees import carry, charges

# the file's columns (other columns are ignored)
SHEET_ROW = "Sheet row"
STUDENT = "Student"
CELLS = ("OTF", "Token", "1st", "2nd")  # each amount column is followed by "<cell> paid" (yes / no)
COLUMNS = (SHEET_ROW, STUDENT, *(x for c in CELLS for x in (c, f"{c} paid")))
NOTE = (
    "{year} fee tracker, paid, sheet row {n}"  # a paid line's note: how a second run knows the child is done
)
REFERENCE = "Fee tracker AY {short}"  # short = the year label without its century: 2026-27 → 26-27
OWED_HERE = (
    "{cell} paid on the sheet, owed here"  # a paid cell the child already owes in the plan (ADR 0177 item 1)
)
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
    cells = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    missing = [c for c in COLUMNS if c not in (cells.fieldnames or [])]
    if missing:
        raise ValueError(f"missing column: {', '.join(missing)}")
    rows: list[Row] = []
    refused: list[Refusal] = []
    for r in cells:
        if not any((r[c] or "").strip() for c in COLUMNS):
            continue
        sheet = (r[SHEET_ROW] or "").strip()
        if not re.fullmatch(r"[0-9]+", sheet):
            refused.append((0, "bad sheet row"))
            continue
        n = int(sheet)
        student = carry._name(r[STUDENT] or "")
        if not student:
            refused.append((n, "no student"))
            continue
        try:
            amounts = [carry._rupees(r[c]) for c in CELLS]
        except ValueError:
            refused.append((n, "bad amount"))
            continue
        flags = [(r[f"{c} paid"] or "").strip().lower() or "no" for c in CELLS]
        if any(f not in ("yes", "no") for f in flags):
            refused.append((n, "bad paid"))
            continue
        paid = tuple(a if f == "yes" else Decimal(0) for a, f in zip(amounts, flags, strict=True))
        rows.append(Row(n, student, paid))  # type: ignore[arg-type]
    return rows, refused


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
    t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    plan = conn.execute(
        "select id from fee_plan where tenant_id = %s and year_label = %s and rules = 'copied'",
        (t, year_label),
    ).fetchone()
    if plan is None:
        raise RuntimeError(f"no copied fee plan {year_label}")
    counts = Counts(
        rows=len(rows),
        loaded=0,
        lines=0,
        payments=0,
        already=0,
        nothing_paid=0,
        refused=0,
        owed_here=0,
        paid=0,
    )
    refused: list[Refusal] = []
    with conn.transaction() as tx:
        sums: dict[db.Id, Decimal] = {}  # family -> what this run brought forward for it
        for row in rows:
            _row(conn, t, plan["id"], row, year_label, paid_on, by, counts, refused, sums)
        for family, amount in sums.items():
            conn.execute(
                "insert into fee_payment (tenant_id, family_id, amount, route, plan_id, paid_on, reference, note,"
                " recorded_by) values (%s, %s, %s, 'brought_forward', %s, %s, %s, %s, %s)",
                (
                    t,
                    family,
                    amount,
                    plan["id"],
                    paid_on,
                    REFERENCE.format(short=year_label[2:]),
                    PAYMENT_NOTE,
                    by,
                ),
            )
            counts["payments"] += 1
        if dry_run:
            raise psycopg.Rollback(tx)
    counts["refused"] = len(refused) - counts["owed_here"]
    return counts, refused


def _row(
    conn: db.Conn,
    t: db.Id,
    plan: db.Id,
    row: Row,
    year: str,
    paid_on: date,
    by: str,
    counts: Counts,
    refused: list[Refusal],
    sums: dict[db.Id, Decimal],
) -> None:
    paid = dict(zip(CELLS, row.paid, strict=True))
    if not any(a > 0 for a in paid.values()):
        counts["nothing_paid"] += 1
        return
    child, why = carry._find(conn, t, row.student, by)
    if child is None:
        refused.append((row.sheet_row, why))
        return
    families = conn.execute(
        "select family_id from family_child where child_id = %s and tenant_id = %s", (child, t)
    ).fetchall()
    if len(families) != 1:
        refused.append((row.sheet_row, "not in a family" if not families else "in two families"))
        return
    family = families[0]["family_id"]
    done = conn.execute(
        "select 1 from fee_charge where plan_id = %s and child_id = %s and (note = %s or starts_with(note, %s))",
        (plan, child, NOTE.format(year=year, n=row.sheet_row), f"{year} fee tracker, paid,"),
    ).fetchone()
    if done:
        counts["already"] += 1
        return
    # the kinds and labels of the owed lines, taken from carry._lines (the paid cells are its OTF/Token/1st/2nd)
    due = carry.Due(paid_on, paid_on, paid_on, paid_on)
    owed = carry.Row(row.sheet_row, row.student, *row.paid, Decimal(0), Decimal(0), "")
    note = NOTE.format(year=year, n=row.sheet_row)
    wrote = False
    for (kind, extra, label, amount, due_on), cell in zip(
        carry._lines(owed, year, due), [c for c in CELLS if paid[c] > 0], strict=True
    ):
        if conn.execute(
            "select 1 from fee_charge c where c.plan_id = %s and c.child_id = %s and c.kind = %s"
            " and c.one_time_code is not distinct from %s and c.instalment_seq is not distinct from %s"
            + charges.LIVE,
            (plan, child, kind, extra.get("code"), extra.get("seq")),
        ).fetchone():
            counts["owed_here"] += 1
            refused.append((row.sheet_row, OWED_HERE.format(cell=cell)))
            continue
        conn.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, one_time_code, instalment_seq,"
            " label, amount, due_on, recorded_by, note) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            (
                t,
                plan,
                family,
                child,
                kind,
                extra.get("code"),
                extra.get("seq"),
                label,
                amount,
                due_on,
                by,
                note,
            ),
        )
        counts["lines"] += 1
        counts["paid"] += int(amount)
        sums[family] = sums.get(family, Decimal(0)) + amount
        wrote = True
    counts["loaded"] += wrote
