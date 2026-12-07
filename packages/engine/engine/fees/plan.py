"""The fee plan's maths: a child's annual fee and the lines of their year, from the seeded plan (ADR 0144).

Every rupee, date, percent and fraction comes from the `fee_*` rows of migration 20270226090000, seeded from the two
2027-28 fee sheets; nothing structural is in code. `load` is the only function that reads the database; the rest are
pure. Whole rupees: a part-year fee and a benefit are rounded half up; instalments are rounded down and the last takes
what is left, so the lines always add up to the fee."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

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
    raise NotImplementedError


def annual_fee(plan: Plan, grade: str, joined_on: date | None) -> Decimal | None:
    """The child's annual fee: their grade's band's fee (None when the grade has no band). A child who joins part-way,
    `plan.starts_on < joined_on <= plan.ends_on`, pays `annual * part_year[joined_on.month] / 12`, rounded half up to
    the rupee (sheet note 6: joining in December at 1,50,000 = 6 months = 75,000)."""
    raise NotImplementedError


def schedule(plan: Plan, grade: str, intake: str, joined_on: date | None, raised_on: date) -> list[Line]:
    """The child's lines for the year, in this order; a line of 0 is left out; `[]` when the grade has no band.

    1. A NEW child: each one-time fee in full (`label` its name), due `raised_on`.
    2. Each fixed (seat) instalment: `min(fixed_amount, what is left of the fee)`; label `name` for a CONTINUING child,
       `new_name` for a NEW one; due its `due_on` for a CONTINUING child, `raised_on` for a NEW one.
    3. The rest of the fee is shared by the share instalments: all of them, except for a child who joins part-way
       (`joined_on > plan.starts_on`), who keeps only those with `due_on >= joined_on`. Each kept instalment gets
       `rest * share / (sum of kept shares)` rounded down to the rupee; the last kept one takes what is left. Label
       its `name`, due its `due_on`. None kept: one line of the whole rest, with the last share instalment's `seq` and
       `name`, due `joined_on`."""
    raise NotImplementedError


def benefit(fee: Decimal, percent: Decimal) -> Decimal:
    """`percent` of `fee`, rounded half up to the rupee, as a positive amount (5% of 1,65,000 = 8,250)."""
    raise NotImplementedError


def capped(cap: Decimal, sibling: Decimal, pay_in_full: Decimal) -> tuple[Decimal, Decimal]:
    """A child's two benefits (positive amounts) held to the cap together: the sibling benefit first, held to `cap`;
    the pay-in-full benefit then gets at most what the cap leaves (8,250 + 8,250 at a cap of 10,000 → 8,250 + 1,750)."""
    raise NotImplementedError


def check_examples(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 2: every `fee_example` row of the school's plans, computed with `schedule` (raised on the plan's
    `starts_on`), comes out to the rupee: `annual_fee`; `at_start` = the one-time lines + the fixed lines; `first` and
    `second` = the share instalments' lines in `seq` order; `total` = all lines (a null example column is not compared).
    → (all match, `PASS worked-examples: 11 of 11 to the rupee` or `FAIL worked-examples: <n> of 11 to the rupee;
    wrong: <example names>`)."""
    raise NotImplementedError
