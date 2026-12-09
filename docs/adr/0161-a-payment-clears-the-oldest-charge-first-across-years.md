# 0161 — A payment clears the oldest charge first, across fee years

Date: 2026-12-07
Status: PROPOSED (coordinator brief for Nimish, 7 Dec 2026 17:27 UTC: "a payment must reduce only the right year's
balance, oldest charge first within a family"). Item 5 ACCEPTED by Nimish, 7 Dec 2026 17:43 UTC.
Goal: none yet — a scoreboard line `year-balance` is proposed with the slice.

## Context
`fee_payment` names a family, never a year (ADR 0144). Until 7 Dec 2026 there was one year (2027-28). Since the
2026-27 load (ADR 0158) live has both: 2026-27 unpaid lines for 96 children, due 30 Nov 2026, and 2027-28 charges for
133 children, whose seat-booking advance (Rs 25,000 a child) is due 15 Dec 2026. Karthik starts recording payments on
/fees now. Every reader took "paid" from `fee_account`, which sums all of a family's payments:

- the desk's year view shows a year's owed beside every year's paid, and its next-due amount subtracts every payment
  from one year's steps;
- `engine fees pay-in-full 2027-28` counts a 2026-27 payment toward paying 2027-28 in full.

## Decision
1. A family's payments fill its charges in order of **due date** (then the year's start, then plan id): the oldest charge
   first, whatever year it sits in. A 2026-27 line due 30 Nov 2026 is paid before the 2027-28 advance due 15 Dec 2026.
   Nothing is stored: the split is read from two views (migration `20270304090000_fee_year_account.sql`).
2. `fee_due_step` (family, year, due date): what falls due then, net of reversals and benefits on that date (a date that
   nets below 0 is credit taken off the year's earliest steps), and how much of it the payments cover. What is paid beyond every step is
   credit on the family's last step. `fee_year_account` (family, year): owed, paid, balance. A family's year balances add
   up to its `fee_account.balance`; `engine fees check year-balance` says so or fails.
3. `engine fees pay-in-full <year>`: a family qualifies when the split as of the 1st instalment's date
   (`fee_due_steps(due1, family, plan)`: standing payments dated on or before it; another year's steps due after
   it wait behind this year's) gives the year at least its charges less the
   benefit. An unmarked payment pays a 2026-27 debt before 2027-28 can earn the benefit; one marked for 2027-28 counts.
4. Every screen that shows a year's paid, balance, overdue or next-due amount reads these views (the desk's switch is a
   follow-up ticket once the /fees rework, #1104, is merged). `fee_account` stays the family total.
5. **A payment may be marked for a year** (Nimish, 7 Dec 2026 17:43 UTC, decision card: "Yes, add a 'for year'
   choice"). `fee_payment.plan_id`, nullable: a marked payment fills that year's steps first, oldest first; what it leaves
   over, and every unmarked payment, goes oldest charge first (item 1). A reversed payment counts for no year. So a
   parent's Rs 25,000 for the 15 Dec seat booking pays the advance even while 2026-27 is owed. The office picks the year
   when recording (fee desk follow-up); unmarked stays the default.
6. Correcting a 2027-28 line (`fee_correct_charge`) leaves its sibling benefit as it was. By design: the benefit is a
   percent of the band's annual fee (ADR 0144), not of the charged lines, and `engine fees check sibling-younger`
   checks it against the band. A negotiated fee is a correction; a different band is a different programme.

## Consequences
- Year balances are right the moment payments are recorded; nothing to migrate or re-run.
- A refund or a reversal moves the split by itself, since nothing is stored.
- The desk shows credit only on the year holding the family's latest due date.
