# 0144 — The fee account: seeded from the two fee sheets, money append-only in the database, the engine only computes

Date: 2026-12-07. Status: decided by the planner, unattended (ADR 0142: build without waiting on Nimish); every item is his to reverse.
Goal: none — the goals are the ten lines of slice `fee-account` in `scoreboard.json` (PROJECT.md M9). Brief: `docs/loop/notes/school-os.md` §3.

## Context
The two 2027-28 fee sheets (existing students; new admissions) give five fee bands with four heads each, a seat line of
25,000 and two instalments that halve the rest, a registration fee (1,000) and admission fee (10,000) for a new joiner,
5% sibling and 5% pay-in-full benefits capped at 10,000 per child per year, a late fee of 100 a day, a 5,000 referral
cashback, a three-month switching benefit, and the part-year rule ("the annual fee covers 12 months (June to May)...
joining in December at 1,50,000 = 6 months = 75,000"). Their "How you pay" tables are worked examples.

## Decided
1. **Every value is a row** (migration `20270226090000`): `fee_plan` (the year and the rule values), `fee_band` and
   `fee_head`, `fee_band_grade` (K1 and K2 pay "Junior KG & Senior KG"; Grade 5 pays Grade 4's, ADR 0141 item 10),
   `fee_instalment`, `fee_one_time`, `fee_part_year` (June 12 ... May 1), and `fee_example`: both "How you pay" tables
   row by row and the December joiner, which the tests and the live check compare the code to.
2. **The fee year is the plan's own** (1 June 2027 to 31 May 2028, from the sheet), not `academic_year`'s dates; a
   child is charged when they have a `year_programme` for the `academic_year` labelled as the plan (`2027-28`), are
   active and are in a family. A grade with no band, or no family: counted, not charged.
3. **A year's lines** (`engine fees raise 2027-28`; `plan.schedule` says it exactly): a new joiner's one-time fees and
   seat booking advance are due the day the charges are raised; a continuing child's seat confirmation is due 15
   December 2026; the rest is halved between 20 March and 20 November 2027. Whole rupees: instalments round down and
   the last takes what is left. **A child who joins part-way** (after 1 June 2027) pays `annual × months / 12`
   (rounded half up), the seat line from it, and the rest across the instalments not yet due when they join, or all
   of it on the joining date when none is left. One-time fees are paid in full.
4. **Sibling benefit**: every child of a family but the eldest (born earliest) gets 5% of their own annual fee (the
   part-year fee when they joined part-way), as a minus line due with their last instalment ("adjusted in the 2nd
   instalment"). The birthday is read through a new logged door, `pii.child_birthday`. A family with a birthday not
   known gets no sibling benefit and is counted for the office; twins are ordered by child id (same amount either way).
5. **Pay-in-full benefit**: the office runs `engine fees pay-in-full 2027-28` after 20 March 2027. A family qualifies
   when its standing payments dated on or before 20 March cover the whole year (the benefit taken off). Each child's
   benefit is 5% of their annual fee, held so that sibling + pay-in-full never pass 10,000 (the sibling benefit first).
6. **Money is held by the database**, not only by code: no row of `fee_charge`, `fee_payment`, `fee_cheque_event` or
   `fee_bank_match` can be updated or deleted; a reversal names its line, is its exact opposite and is made once; cash
   needs a receipt number, a cheque its number; a cheque counts as paid when recorded at the desk, and a bounce writes
   the reversal of its payment in the same step. Balance is the view `fee_account`: charges minus payments.
7. **Who writes what**: the office's screens write payment, reversal, cheque and match rows directly (as F1's screens
   write `year_programme`); the engine computes: the year's charges, pay-in-full, reading a bank statement and proposing
   matches, and the ten live checks. One engine route, `POST /fees/statement`, takes an uploaded statement's text.
8. **Bank tally**: the statement is ICICI's net-banking CSV (assumed: no sample was available; the reader takes
   other common heading names and refuses a file whose headings it cannot find, naming what it needs). Only money-in
   lines are kept; a line seen in an earlier upload is not added twice. A line is proposed to a recorded transfer or
   cheque only when exactly one has the same amount within 2 days (`fee_plan.match_days`, not from the sheets); a
   person confirms, or sets a line aside with a note. Lines carry payers' names, so they live in `pii`. A confirmation
   cannot be undone tonight.
9. **Access** as the family record (ADR 0143 item 7): kind `staff`, the 'everything' group (the office) only; an
   educator sees no row. The plan is the published sheet: school-wide.
10. **Screens**: `SO-fee-desk` at `/setup/fees`, `SO-fees` at `/setup/fees/[family]`, `SO-bank-tally` at
    `/setup/fees/bank`, office only.

## Not tonight (seeded where the sheet gives a value, not used)
Late fees (100 a day is in `fee_plan`; no line is raised; the office will confirm proposed ones later); referral and
switching benefits (the schema takes them with a note; no screen); daycare; transport (ADR 0141 item 11); receipts and
reminders; an XLS statement; undoing a match; correcting a charge other than by reversing it and raising again.

## Why
Each is the reading of the sheet that never guesses and is one row or one rule to change. Putting the money rules in
the database means no screen, command or future WhatsApp route can edit money, whoever writes the code.
