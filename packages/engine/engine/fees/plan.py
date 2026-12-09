"""The fee plan's maths: a child's annual fee and the lines of their year, from the seeded plan (ADR 0144).

Every rupee, date, percent and fraction comes from the `fee_*` rows of migration 20270226090000, seeded from the two
2027-28 fee sheets; nothing structural is in code. `load` is the only function that reads the database; the rest are
pure. Whole rupees: a part-year fee and a benefit are rounded half up; instalments are rounded down and the last takes
what is left, so the lines always add up to the fee."""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal
from typing import Any, LiteralString

from engine.core import db

INSTALMENT = "instalment"
ONE_TIME = "one_time"
NEW = "new"
CONTINUING = "continuing"


@dataclass(frozen=True)
class Instalment:
    """One `fee_instalment` row: the seat line has `fixed_amount`, an instalment a `share` of what is left."""

    seq: int
    name: str
    new_name: str
    due_on: date
    fixed_amount: Decimal | None
    share: Decimal | None


@dataclass(frozen=True)
class OneTime:
    """One `fee_one_time` row."""

    code: str
    name: str
    amount: Decimal


@dataclass(frozen=True)
class Plan:
    """One school year's `fee_plan` with its rows. `band_of`: grade code → band code; `annual`: band code → annual
    fee; `instalments` in `seq` order; `one_time` in the order registration, admission; `part_year`: calendar month of
    joining → months paid for."""

    id: str
    year_label: str
    starts_on: date
    ends_on: date
    sibling_percent: Decimal
    pay_in_full_percent: Decimal
    benefit_cap: Decimal
    band_of: dict[str, str]
    annual: dict[str, Decimal]
    instalments: tuple[Instalment, ...]
    one_time: tuple[OneTime, ...]
    part_year: dict[int, int]


@dataclass(frozen=True)
class Line:
    """One line a child's family owes, before it is a `fee_charge` row."""

    kind: str  # INSTALMENT or ONE_TIME
    label: str
    amount: Decimal
    due_on: date
    instalment_seq: int | None = None
    one_time_code: str | None = None


def load(conn: db.Conn, tenant: db.Id, year_label: str) -> Plan:
    """The school's plan for `year_label` ('2027-28') with its bands, grades, instalments, one-time fees and part-year
    months. No plan for that year: LookupError naming the year."""
    head = conn.execute(
        "select * from fee_plan where tenant_id = %s and year_label = %s", (tenant, year_label)
    ).fetchone()
    if head is None:
        raise LookupError(f"no fee plan for {year_label}")
    p = head["id"]

    def rows(sql: LiteralString) -> list[dict[str, Any]]:
        return conn.execute(sql, (p,)).fetchall()

    return Plan(
        id=str(p),
        year_label=head["year_label"],
        starts_on=head["starts_on"],
        ends_on=head["ends_on"],
        sibling_percent=head["sibling_percent"],
        pay_in_full_percent=head["pay_in_full_percent"],
        benefit_cap=head["benefit_cap"],
        band_of={
            r["grade_code"]: r["band_code"] for r in rows("select * from fee_band_grade where plan_id = %s")
        },
        annual={r["code"]: r["annual_fee"] for r in rows("select * from fee_band where plan_id = %s")},
        instalments=tuple(
            Instalment(r["seq"], r["name"], r["new_name"], r["due_on"], r["fixed_amount"], r["share"])
            for r in rows("select * from fee_instalment where plan_id = %s order by seq")
        ),
        one_time=tuple(
            OneTime(r["code"], r["name"], r["amount"])
            for r in rows("select * from fee_one_time where plan_id = %s order by amount")
        ),
        part_year={r["month"]: r["months"] for r in rows("select * from fee_part_year where plan_id = %s")},
    )


def _rupees(value: Decimal, rounding: str = ROUND_HALF_UP) -> Decimal:
    return value.quantize(Decimal("1"), rounding=rounding)


def annual_fee(plan: Plan, grade: str | None, joined_on: date | None) -> Decimal | None:
    """The child's annual fee: their grade's band's fee (None when the grade has no band). A child who joins part-way,
    `plan.starts_on < joined_on <= plan.ends_on`, pays `annual * part_year[joined_on.month] / 12`, rounded half up to
    the rupee (sheet note 6: joining in December at 1,50,000 = 6 months = 75,000)."""
    band = plan.band_of.get(grade) if grade else None
    if band is None:
        return None
    annual = plan.annual[band]
    if joined_on is not None and plan.starts_on < joined_on <= plan.ends_on:
        return _rupees(annual * plan.part_year[joined_on.month] / 12)
    return annual


def schedule(
    plan: Plan, grade: str | None, intake: str, joined_on: date | None, raised_on: date
) -> list[Line]:
    """The child's lines for the year, in this order; a line of 0 is left out; `[]` when the grade has no band.

    1. A NEW child: each one-time fee in full (`label` its name), due `raised_on`.
    2. Each fixed (seat) instalment: `min(fixed_amount, what is left of the fee)`; label `name` for a CONTINUING child,
       `new_name` for a NEW one; due its `due_on` for a CONTINUING child, `raised_on` for a NEW one.
    3. The rest of the fee is shared by the share instalments: all of them, except for a child who joins part-way
       (`joined_on > plan.starts_on`), who keeps only those with `due_on >= joined_on`. Each kept instalment gets
       `rest * share / (sum of kept shares)` rounded down to the rupee; the last kept one takes what is left. Label
       its `name`, due its `due_on`. None kept: one line of the whole rest, with the last share instalment's `seq` and
       `name`, due `joined_on`."""
    fee = annual_fee(plan, grade, joined_on)
    if fee is None:
        return []
    new = intake == NEW
    lines = (
        [Line(ONE_TIME, o.name, o.amount, raised_on, one_time_code=o.code) for o in plan.one_time]
        if new
        else []
    )
    left = fee
    for i in plan.instalments:
        if i.fixed_amount is None:
            continue
        amount = min(i.fixed_amount, left)
        left -= amount
        lines.append(
            Line(INSTALMENT, i.new_name if new else i.name, amount, raised_on if new else i.due_on, i.seq)
        )
    lines += _shared(plan, left, joined_on)
    return [x for x in lines if x.amount]


def _shared(plan: Plan, rest: Decimal, joined_on: date | None) -> list[Line]:
    shares = [i for i in plan.instalments if i.share is not None]
    part_way = joined_on is not None and joined_on > plan.starts_on
    kept = [i for i in shares if joined_on is None or not part_way or i.due_on >= joined_on]
    if not kept:
        return (
            [Line(INSTALMENT, shares[-1].name, rest, joined_on, shares[-1].seq)]
            if shares and joined_on
            else []
        )
    total = sum((i.share for i in kept if i.share is not None), Decimal(0))
    lines: list[Line] = []
    for i in kept[:-1]:
        amount = _rupees(rest * (i.share or 0) / total, ROUND_FLOOR)
        lines.append(Line(INSTALMENT, i.name, amount, i.due_on, i.seq))
    last = kept[-1]
    lines.append(
        Line(INSTALMENT, last.name, rest - sum((x.amount for x in lines), Decimal(0)), last.due_on, last.seq)
    )
    return lines


def benefit(fee: Decimal, percent: Decimal) -> Decimal:
    """`percent` of `fee`, rounded half up to the rupee, as a positive amount (5% of 1,65,000 = 8,250)."""
    return _rupees(fee * percent / 100)


def capped(cap: Decimal, sibling: Decimal, pay_in_full: Decimal) -> tuple[Decimal, Decimal]:
    """A child's two benefits (positive amounts) held to the cap together: the sibling benefit first, held to `cap`;
    the pay-in-full benefit then gets at most what the cap leaves (8,250 + 8,250 at a cap of 10,000 → 8,250 + 1,750)."""
    s = min(sibling, cap)
    return s, min(pay_in_full, cap - s)


def check_examples(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 2: every `fee_example` row of the school's plans, computed with `schedule` (raised on the plan's
    `starts_on`), comes out to the rupee: `annual_fee`; `at_start` = the one-time lines + the fixed lines; `first` and
    `second` = the share instalments' lines in `seq` order; `total` = all lines (a null example column is not compared).
    → (all match, `PASS worked-examples: 11 of 11 to the rupee` or `FAIL worked-examples: <n> of 11 to the rupee;
    wrong: <example names>`)."""
    plans: dict[str, Plan] = {}
    wrong: list[str] = []
    examples = conn.execute(
        "select e.*, p.year_label from fee_example e join fee_plan p on p.id = e.plan_id"
        " where p.tenant_id = %s order by p.year_label, e.name",
        (tenant,),
    ).fetchall()
    for e in examples:
        plan = plans.get(e["year_label"]) or plans.setdefault(
            e["year_label"], load(conn, tenant, e["year_label"])
        )
        if not _matches(plan, e):
            wrong.append(e["name"])
    n, ok = len(examples), len(examples) - len(wrong)
    if wrong:
        return False, f"FAIL worked-examples: {ok} of {n} to the rupee; wrong: {', '.join(wrong)}"
    return True, f"PASS worked-examples: {ok} of {n} to the rupee"


def _matches(plan: Plan, e: dict[str, Any]) -> bool:
    lines = schedule(plan, e["grade_code"], e["intake"], e["joined_on"], plan.starts_on)
    fixed = {i.seq for i in plan.instalments if i.fixed_amount is not None}
    shared = [x.amount for x in lines if x.kind == INSTALMENT and x.instalment_seq not in fixed]
    got = {
        "annual_fee": annual_fee(plan, e["grade_code"], e["joined_on"]),
        "at_start": sum(
            (x.amount for x in lines if x.kind == ONE_TIME or x.instalment_seq in fixed), Decimal(0)
        ),
        "first": shared[0] if shared else Decimal(0),
        "second": shared[1] if len(shared) > 1 else Decimal(0),
        "total": sum((x.amount for x in lines), Decimal(0)),
    }
    return all(e[k] is None or e[k] == v for k, v in got.items())
