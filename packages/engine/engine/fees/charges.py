"""`engine fees raise <year>`: every enrolled child's charges for a school year, with the sibling benefit (ADR 0144).

A child is charged when they have a `year_programme` for the plan's school year (`academic_year.label` =
`fee_plan.year_label`), are active, and are in a family (`family_child`). The lines are `plan.schedule`'s. Money is never
edited: a run adds what is missing and changes nothing already there, so a second run adds nothing."""

from typing import TypedDict

from engine.core import db

SIBLING = "sibling"


class Counts(TypedDict):
    children: int  # children with a programme for the year
    charged: int  # children charged by this run
    already: int  # children who already had a live instalment line: left as they are
    no_band: int  # a grade with no fee band: not charged
    no_family: int  # a programme but no family: not charged
    lines: int  # fee_charge rows added (benefits included)
    siblings: int  # sibling benefit lines added
    sibling_unread: (
        int  # families of two or more charged children with a birthday not known: no sibling benefit
    )
    owed: int  # the rupees added by this run, benefits taken off


def raise_year(conn: db.Conn, year_label: str, *, by: str, dry_run: bool = False) -> Counts:
    """Charge the school's children for `year_label`, in one transaction (`with conn.transaction()`; rolled back when
    `dry_run`, after the counts are read). The school is `tenant.slug = db.tenant_slug()`; `raised_on` is
    `settings.school_today(conn)`. No `academic_year` of that label: RuntimeError("no school year 2027-28: run
    engine family import first").

    1. Each child: `plan.schedule(plan, year_programme.grade_code, .intake, .joined_on, raised_on)`. A child with a
       live instalment line in this plan (a `kind = 'instalment'` row no `reverses` points at) is `already`: skip it.
       Insert each line as `fee_charge` (plan, family, child, kind, label, amount, due_on, instalment_seq or
       one_time_code, recorded_by = `by`); a one-time line uses `on conflict do nothing` (charged once, ever).
    2. The sibling benefit (ADR 0142: the younger child; ADR 0144: every child but the eldest): per family, the
       children charged in this plan (now or before). Two or more: each one's birthday from
       `select pii.child_birthday(%s, %s)` (child, `by`), never `pii.child`. Any birthday None → no benefit in that
       family, `sibling_unread += 1`. Else order by (birthday, child id); every child but the first gets one line,
       unless it has a live sibling line: kind 'benefit', benefit 'sibling', label 'Sibling benefit', amount
       `-min(plan.benefit(annual fee, plan.sibling_percent), plan.benefit_cap)` where the annual fee is
       `plan.annual_fee(plan, grade, joined_on)`, due the `due_on` of that child's last instalment line.
    3. Print nothing; no name, birthday or amount of a child in a log."""
    raise NotImplementedError


def check_one_time(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 3: every NEW child charged in a plan has each of the plan's one-time fees exactly once, and no
    CONTINUING child has one. → `PASS one-time-once: <n> new joiners charged once each, 0 continuing charged` or FAIL
    with the counts that break it."""
    raise NotImplementedError


def check_sibling(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 4: in every family of two or more charged children whose birthdays are known (read through
    `pii.child_birthday`, actor 'engine fees check'), every child but the eldest has one live sibling line equal to
    `-min(benefit(annual fee, sibling_percent), benefit_cap)`, and the eldest none. → `PASS sibling-younger: <n>
    families, <m> younger children, <u> families with a birthday not known` or FAIL with the counts."""
    raise NotImplementedError


def check_cap(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 6: for every child and plan, the live sibling and pay-in-full lines together never pass the
    plan's `benefit_cap`. → `PASS benefit-cap: <n> children with a benefit, none over <cap>` or FAIL with the count."""
    raise NotImplementedError


def check_part_year(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 7: every charged child who joined part-way (`starts_on < joined_on <= ends_on`) has live
    instalment lines that add up to `plan.annual_fee(...)` for the month of joining. → `PASS part-year: <n> children
    joined part-way, each charged for the months left` or FAIL with the count."""
    raise NotImplementedError
