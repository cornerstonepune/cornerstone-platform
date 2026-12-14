# 0178 — A changed next-year grade reprices the year's fee

Date: 2026-12-08
Status: ACCEPTED in principle (Nimish, 8 Dec 2026 06:53 UTC, decision card "When the office changes a child's next-year
grade, reprice the 2027-28 fee?": "Reprice automatically"). The steps below are this ADR's proposal for how.
Goal: none — a money rule proved by packages/engine/tests/test_fee_reprice.py
Builds on: ADR 0143 (family import places each child one grade up next year, `year_programme.set_by = 'rule'`), 0144
(charges raised per grade band; money append-only), 0161 (payments clear the oldest charge first).

## Context
`engine fees raise 2027-28` priced each child at their 2027-28 `year_programme.grade_code`, the import's guess (one grade
up). The office corrects a guess on /setup/families (`year_programme` is updated, `set_by = 'office'`), but nothing
reprices: the child keeps the old grade's fee and nobody is told. Money is never edited (ADR 0144): a correction is a
reversal plus a new line.

## Decision
1. **One door**: engine `fees.reprice.child(conn, child, year_label, grade, *, by, why)` and route
   `POST /fees/reprice {actor, child_id, year_label, grade_code, campus_id, daycare, why}`; the families page's
   "change next year" action calls it instead of updating `year_programme` itself. In one transaction it updates the
   programme (as today: `set_by 'office'`, note = why) and reprices, or does neither.
2. **Reprice** only when the year's plan is computed (`rules = 'computed'`) and the child has a live instalment line in
   it. Then: reverse every live **instalment** line of the child in that plan and every live sibling-benefit line of
   the child's family in that plan, each reversal noting "grade <old> → <new>: <why>". Nothing else is reversed: the
   one-time fee (charged once whatever the grade), late fees, referral and switching benefits and service lines
   (daycare, after-school, transport) stay. Then raise the family again for the plan (`charges.raise_year`'s rules,
   limited to that family), so the child
   gets the new grade's lines and the family's sibling benefit is worked out afresh. Payments are untouched; ADR 0161
   re-reads what they clear.
3. **Refused, nothing saved**, when the year is charged for the child: a grade with no fee band in the plan ("There is
   no 2027-28 fee for <grade name>."); a family holding a live pay-in-full benefit in the plan ("This family paid the
   year in full: correct its fee by hand.", since a new sibling benefit could break the cap that line was sized to).
   The same grade, campus and daycare as now: nothing to do, no lines touched. The programme row is locked while it is
   read, so two saves at once run one after the other. (Amended 8 Dec after review.)
4. A grade changed before the year is charged (no live instalment line) only updates the programme: the year's
   raise prices it.
5. The families page says what happened: "Saved as the office's. 2027-28 fee repriced: ₹1,38,500 → ₹1,65,000." (the family's total) or "Saved as the office's." when
   nothing was charged yet.

## Consequences
- The panel shows the reversed lines and the new ones (append-only): the office can see the old and the new fee.
- A sibling's benefit line may be reversed and raised again with the same amount when the eldest does not change; that
  is noise in the history, accepted for a rule that is always right.
- Copied years (2026-27) are never repriced: their lines are the office's sheet.
- Known gaps (review 8 Dec, follow-ups): raising the family again also charges a sibling who has a programme but no
  lines yet, and the page's before → after then includes that sibling; a charged pay-in-full family cannot change only
  its campus or daycare here (refused, nothing saved); a new joiner's re-raised seat line is dated today, not the
  original raise date.

## Amended by ADR 0228 (14 Dec 2026)
A child with an agreed fee is never repriced: the programme changes, the lines stay, and the office is told so.
