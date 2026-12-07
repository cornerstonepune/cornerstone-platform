"""`engine fees carry <csv>`: a school year's balances copied in from the office's sheet, as what is still owed (ADR 0158).

The file is the checked dues list made from the fee tracker (one row per child, made on Nimish's Mac; it holds names, so it
never enters git or a log). Only unpaid lines become `fee_charge` rows, in the year's copied plan (`fee_plan.rules =
'copied'`); nothing paid is invented as a `fee_payment`. A row the sheet disagrees with itself on is loaded with an open
`fee_check`, which keeps the family out of the balance reminder until the office settles it on the fee desk (ADR 0158
item 8). A second run adds nothing for a child already loaded. Counts and sheet row numbers are printed, never a name."""

import csv
import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any, TypedDict

import psycopg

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
]  # (sheet row, reason): reasons are "no student", "bad amount", "bad sheet row", "no child of that name",
# "<n> children of that name", "not in a family", "in two families"


def read(text: str) -> tuple[list[Row], list[Refusal]]:
    """The dues list's CSV text (a header row with at least `COLUMNS`, any order; a BOM is allowed) → its rows, and
    the rows refused before any database read. A missing column: ValueError naming it.

    A row whose cells are all blank is skipped (a sheet's trailing lines). A `Sheet row` that is not a whole number
    refuses the row as (0, "bad sheet row"). An amount cell is ASCII digits (`[0-9]+`), with or without thousands
    commas, or blank (= 0); anything else (a fraction, a negative, text, `#N/A`, another script's digits) refuses the
    row as "bad amount". A blank `Student` refuses it as "no student". `Student` and `Check with Karthik` are
    stripped; inner runs of spaces in `Student` become one."""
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
        student = _name(r[STUDENT] or "")
        if not student:
            refused.append((n, "no student"))
            continue
        try:
            a = [_rupees(r[c]) for c in (OTF, TOKEN, FIRST, SECOND, PENDING, TRANSPORT)]
        except ValueError:
            refused.append((n, "bad amount"))
            continue
        rows.append(Row(n, student, a[0], a[1], a[2], a[3], a[4], a[5], (r[CHECK] or "").strip()))
    return rows, refused


def _name(text: str) -> str:
    return re.sub(r" +", " ", text.strip())


def _rupees(cell: str | None) -> Decimal:
    """ASCII digits, commas allowed; blank is 0. Anything else: ValueError."""
    text = (cell or "").strip().replace(",", "")
    if text and not re.fullmatch(r"[0-9]+", text):
        raise ValueError(text)
    return Decimal(text or 0)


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
    t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    plan = conn.execute(
        "select id from fee_plan where tenant_id = %s and year_label = %s and rules = 'copied'",
        (t, year_label),
    ).fetchone()
    if plan is None:
        raise RuntimeError(f"no copied fee plan {year_label}")
    counts = Counts(rows=len(rows), loaded=0, lines=0, checks=0, already=0, nothing_owed=0, refused=0, owed=0)
    refused: list[Refusal] = []
    with conn.transaction() as tx:
        for row in rows:
            _carry_row(conn, t, plan["id"], row, year_label, due, by, counts, refused)
        if dry_run:
            raise psycopg.Rollback(tx)
    counts["refused"] = len(refused)
    return counts, refused


def _carry_row(
    conn: db.Conn,
    t: db.Id,
    plan: db.Id,
    row: Row,
    year: str,
    due: Due,
    by: str,
    counts: Counts,
    refused: list[Refusal],
) -> None:
    lines = _lines(row, year, due)
    if not lines and row.pending == 0:
        counts["nothing_owed"] += 1
        return
    child, why = _find(conn, t, row.student, by)
    if child is None:
        refused.append((row.sheet_row, why))
        return
    families = conn.execute(
        "select family_id from family_child where child_id = %s and tenant_id = %s", (child, t)
    ).fetchall()
    if len(families) != 1:
        refused.append((row.sheet_row, "not in a family" if not families else "in two families"))
        return
    family = families[0]
    if _has_lines(conn, plan, child):
        counts["already"] += 1
        return
    note = f"{year} fee tracker, sheet row {row.sheet_row}"
    for kind, extra, label, amount, due_on in lines:
        conn.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, one_time_code, instalment_seq,"
            " service, label, amount, due_on, recorded_by, note) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            (t, plan, family["family_id"], child, kind, extra.get("code"), extra.get("seq"))
            + (extra.get("service"), label, amount, due_on, by, note),
        )
        counts["lines"] += 1
        counts["owed"] += int(amount)
    counts["loaded"] += 1
    reason = _doubt(row)
    if reason:
        conn.execute(
            "insert into fee_check (tenant_id, plan_id, family_id, child_id, reason, raised_by)"
            " values (%s, %s, %s, %s, %s, %s)",
            (t, plan, family["family_id"], child, reason, by),
        )
        counts["checks"] += 1


Line = tuple[str, dict[str, Any], str, Decimal, date]


def _lines(row: Row, year: str, due: Due) -> list[Line]:
    """The lines a row owes: (kind, kind's own column, label, amount, due date), amounts of 0 left out."""
    want: list[Line] = [
        ("one_time", {"code": "admission"}, "One-time fee", row.otf, due.token),
        ("instalment", {"seq": 1}, "Seat token", row.token, due.token),
        ("instalment", {"seq": 2}, "1st instalment", row.first, due.first),
        ("instalment", {"seq": 3}, "2nd instalment", row.second, due.second),
        ("service", {"service": "transport"}, f"Transport {year}", row.transport, due.transport),
    ]
    return [x for x in want if x[3] > 0]


def _doubt(row: Row) -> str:
    """Why the row needs checking, in fixed words and numbers (never the sheet's note); "" when it does not."""
    lines = row.otf + row.token + row.first + row.second
    if lines != row.pending:
        return f"lines {lines}, Pending {row.pending} (sheet row {row.sheet_row})"
    if row.check:
        return f"flagged on the sheet (sheet row {row.sheet_row})"
    return ""


def _find(conn: db.Conn, t: db.Id, student: str, by: str) -> tuple[Any, str]:
    """The one child of this school with that name, through the logged doors; else None and the reason."""
    want = _name(student).lower()
    found = []
    for c in conn.execute("select * from pii.find_children(%s, %s, %s)", (t, student, by)).fetchall():
        child = next(iter(c.values()))
        who = conn.execute("select * from pii.read_child(%s, %s)", (child, by)).fetchone()
        if who and _name(f"{who['first_name']} {who['last_name']}").lower() == want:
            found.append(child)
    if len(found) == 1:
        return found[0], ""
    return None, "no child of that name" if not found else f"{len(found)} children of that name"


def _has_lines(conn: db.Conn, plan: db.Id, child: Any) -> bool:
    return bool(
        conn.execute(
            "select 1 from fee_charge c where c.plan_id = %s and c.child_id = %s and c.kind <> 'reversal'"
            " and not exists (select 1 from fee_charge r where r.reverses = c.id)"
            " union all select 1 from fee_check k where k.plan_id = %s and k.child_id = %s and k.settled_at is null",
            (plan, child, plan, child),
        ).fetchone()
    )
