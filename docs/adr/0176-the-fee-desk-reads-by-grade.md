# 0176 — The fee desk reads by grade

Date: 2026-12-08
Status: PROPOSED (Nimish, 8 Dec 2026 06:47 UTC: "on the fees page, we need some better filtration. We need like grade
level summaries and such ... better analytics on the fees. That's such a critical component.")
Goal: none — a reading of money already recorded; proved by apps/web/tests/u175-fee-by-grade.spec.ts
Drawing: `design/wireframes/SO-fee-desk.html` (v3: the "By grade" table and the grade, class and overdue-age filters).
Builds on: ADR 0151 (fees at /fees), 0153 (one design system), 0161 (payments clear the oldest charge first; views
`fee_due_step`, `fee_year_account`).

## Context
The desk lists one row per family for a fee year, with four numbers on top (owed, collected, overdue, due soon) and a
status filter. The office cannot see which grade is collecting badly, how old the overdue money is, or narrow the list
to one grade or class. Money is held per family (`fee_payment.family_id`), and ADR 0161 spreads a family's payments over
its *steps* (family, year, due date), not over its children; a grade is a child's, per year (`year_programme.grade_code`).

## Decision
1. **A "By grade" table** sits between the summary row and the family table, for the chosen year. One row per grade with
   a child charged in the year (the child's `year_programme` grade for that year), in the grade's order (`grade.ord`),
   then a Total row: Grade · Children · Billed · Collected · Outstanding · % collected ·
   Overdue · 0–30 days · 31–60 · 61–90 · Over 90. Compact (one line a grade); the family table keeps the space.
2. **A grade's money is its children's shares of the family's due steps** (ADR 0161: a step = family, year, due date; a
   date whose net is below 0 lowers the earliest steps). Each step is shared over the charges of its date in proportion
   to each child's own net on that date, counting only children whose net there is above 0 (a child whose benefit
   outweighs its charge on a date takes no share of it; lines with no child count as one more such share): a child's **Billed** = the sum of its shares
   of the step amounts, **Collected** = of the step paid, **Outstanding** = of the step unpaid. So Billed = Collected +
   Outstanding on every row and no figure is ever below zero; a benefit on a date of its own (referral, switching) is
   shared by the children of the steps it lowers. Charges with no child, and children with no programme for the year,
   go in one **"No grade"** row; a child whose every line is reversed is not counted (shown only when it holds money). Credit beyond every step (ADR 0161 item 4) is not
   shared out: **Total** is the year's (`fee_year_account`: Billed = owed, Collected = paid with the credit inside it,
   "credit ₹x" beside it), so the grade rows + No grade + credit = Total. Code computes every number; the table never
   rounds before the sum. (Amended 8 Dec after review: Billed was the child's net charges, which let a grade's
   Outstanding go below zero when a benefit sat on its own date.)
3. **Overdue and its age** come from unpaid steps due **on or before today**, the desk's own rule (ADR 0151), so the
   Overdue number, the table and every filter agree: unpaid aged by today − due date, buckets **0–30 days** (due today
   counts), 31–60, 61–90, Over 90. % collected = collected ÷ billed, one decimal; a grade billed ₹0 shows "–".
   **One line above the table says where to look**: the grade with the lowest % collected among grades billed above ₹0
   ("Lowest collected: Grade 3, 0.0% of ₹27,00,000"), and when anything is overdue, the grade with the most overdue
   ("Most overdue: K2, ₹1,25,000"); that grade's row carries a warning tag. Nothing is overdue and every grade is above
   the year's % collected: the line says "No grade stands out."
4. **Clicking a grade filters the families** (`?grade=<code>`); the table marks the chosen row. Filters on the family
   table, all in the URL so a link reopens the same view: year (exists), status (exists), **grade**, **class**
   (`?class=<school_class id>`, from the child's enrolment on the year's first day; a year with no classes yet, such as
   2027-28 before June, offers no class filter), **overdue age** (`?age=30|60|90|90+`). A family shows under a grade or
   class when any of its children is in it; its row figures stay the family's whole year.
5. **The summary row's numbers obey the filters** (grade, class, age), so "Collected" for Grade 3 reads Grade 3's share.
6. **Read-only.** No migration if the share in item 2 is computed in the page's query from `fee_due_steps` and
   `fee_charge`; if the query is too slow on live (131 families), a view `fee_child_year` follows in its own ADR.

## Consequences
- 2026-27 holds only what was still owed on 7 Dec (ADR 0158): its Billed is the unpaid part, so its % collected reads
  low and is not the year's collection rate until the year's full charges and payments are loaded (Nimish's decision
  card 8 Dec). The table says so under its title for a year whose plan `rules` is `copied`.
- A sibling discount sits on one child's lines (as raised), so that child's grade carries it; per-child billed may
  differ from the fee schedule by the discount.
- Not decided here: download as CSV, month-by-month collection, transport and daycare (`kind = 'service'`) as their own
  columns (they count in Billed today).
