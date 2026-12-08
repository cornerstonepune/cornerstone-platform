"""`fees.reprice`: a child's next-year grade changed by the office reprices that year's fee (ADR 0178).

The family import guessed each child's next-year grade (one up, ADR 0143) and `engine fees raise` priced it (ADR 0144).
When the office corrects the grade, this updates the programme and, if the year is already charged, reverses the
child's lines and the family's sibling benefit and raises the family again, in one transaction. Money is never
edited: every change is a reversal plus a new line. No name is read or logged."""

from decimal import Decimal
from typing import TypedDict

from engine.core import db


class Repriced(TypedDict):
    repriced: bool  # False: the year was not charged for the child yet (or is a copied year): only the programme changed
    before: Decimal  # the family's live charges in the year's plan before (0 when not charged)
    after: Decimal  # the same after


def child(
    conn: db.Conn,
    child_id: str,
    year_label: str,
    grade: str,
    *,
    campus: str,
    daycare: bool,
    by: str,
    why: str,
) -> Repriced:
    """Set the child's `year_programme` for `year_label` to (grade, campus, daycare) as the office's (`set_by 'office'`,
    `note` = why, `recorded_by` = by) and reprice, in one transaction (`with conn.transaction()`): both or neither.
    The school is `tenant.slug = db.tenant_slug()`.

    Refused (ValueError, nothing written):
    - `why` blank → "Say the reason: the office's correction always has one."
    - the child has no programme for that year in this school → LookupError("This child has no programme for that year.")
    - same grade, campus and daycare as now → nothing changes; returns repriced False with before == after.
    - the year is charged for the child (below) and has no fee for `grade` (`plan.annual_fee(...)` is None) →
      ValueError("There is no 2027-28 fee for <grade.name>."). An uncharged child may move to such a grade (only the
      programme moves).
    - the year is charged for the child and the family holds a live pay-in-full benefit line in the plan →
      ValueError("This family paid the year in full: correct its fee by hand.") (a new sibling benefit could break the
      benefit cap the pay-in-full line was sized to).
    The programme row is read `for update`, so two saves at once run one after the other.

    Reprice only when the plan of `year_label` has `rules = 'computed'` and the child has a live instalment line in it:
    1. Reverse (kind 'reversal', `reverses` = the line, amount = minus it, note "grade <old> → <new>: <why>") every live
       instalment line of the child in that plan and every live sibling-benefit line of the child's family in that
       plan. Nothing else: the one-time fee (charged once whatever the grade), late fees, referral and switching
       benefits and service lines (daycare, after-school, transport) stay as they are.
    2. Raise the family again for that plan with `charges.raise_year`'s rules limited to this family (the child gets the
       new grade's schedule; the family's sibling benefit is worked out afresh; untouched siblings keep their lines).
    Payments are never touched. `before`/`after` = the sum of the family's live lines in the plan."""
    raise NotImplementedError
