# 0158 — 2026-27 balances enter the fee account as what is still owed

Date: 2026-12-07
Status: ACCEPTED (Nimish, 7 Dec 2026 12:05 UTC: "agreed with all", after the plan: load 2026-27 dues incl. transport, remind both parents). Nimish asked for it on 7 Dec 2026 ("I want us to embed this year fees also ... how this can then be used to track
the parents for this year in terms of the remainder fees"; year confirmed as 2026-27, the "AY 26-27" tab). Reverses ADR 0141 item 1
("2026-27 stays as it is; every family starts at zero").
Goal: none — proposed; a scoreboard line is added when Nimish agrees.

## Context
The school's 2026-27 fees live in the office's fee tracker sheet (tab "AY 26-27"): per child the applicable fee after adjustments,
the one-time fee for new joiners, the seat token, the 1st and 2nd instalments, what was paid of each, and a Pending total. The
platform holds 2027-28 only (raised on live 7 Dec). From December a family can owe on both years at once.

The sheet has totals per instalment but no payment dates, routes or references. Its adjustments are case by case and do not follow
the 2027-28 rules (sibling percent, cap).

How the office reads it (Karthik, call with Nimish, 7 Dec 2026, transcript PDF in the project thread):
- An instalment amount in **red font is unpaid**, in black it is paid. A **whole row highlighted** means the year is settled.
  "Whether the color coding is fully up to date—not quite for the most recent transactions."
- When a parent asks, he quotes the red amount, **plus any pending transport**, as one total.
- "OTF" is the one-time fee for a new joiner. Columns W onward ("P ...") are what was paid; "Pending" is the sheet's own sum.
- Transport 2026-27 is its own tab (fee by distance, two instalments), kept filtered to the few children who still owe. A filter only
  hides rows on screen: the import reads every row and uses the same red-font rule.
- Daycare and after-school are not in this workbook (ADR 0157).

## Decision (proposed)
1. A `fee_plan` for 2026-27 holds the year's dates only; its charges are **copied amounts**, never computed by the 2027-28 rules.
   The plan says so in a new column (`fee_plan.rules = 'copied'`, default `'computed'`), and every rule check (one-time-once,
   sibling-younger, benefit-cap, part-year, examples) skips copied plans by that column. Today those checks would skip 2026-27 only
   by accident (they join `year_programme`, which has no 2026-27 rows); an accident is not a rule. The fee desk reads the newest
   plan by `starts_on`, so it keeps showing 2027-28 until its year switch lands (fee desk thread, #1104).
2. Per child, only the **unpaid** lines become `fee_charge` rows (seat token, one-time fee, 1st, 2nd instalment), each with its
   original due date and a note naming the sheet row. Paid lines are kept in the import's log, not as `fee_payment` rows:
   an invented payment with no date or reference would poison the bank tally.
3. An instalment is unpaid when its amount cell is in red font. The import reads that and the sheet's paid columns, and lists every
   child where the two disagree (red but a paid amount filled in, or black with nothing paid) for the office to settle by hand.
   Pending transport instalments (Transport 26-27, same red rule) become `kind = 'service'`, `service = transport` charges (ADR 0157).
4. The import refuses a child whose unpaid lines do not add up to the sheet's Pending, a row with #N/A, and a row with no grade, and
   lists them for the office. Children are matched to the family record by a list Nimish and the office tick; no match on a guess.
5. Dry run first on a copy of the database; the live load is the paste-block route of 7 Dec, after Nimish's go.
6. From the day of the load, every 2026-27 payment is recorded on /fees; the sheet stops being the record.
7. The 2026-27 daycare and after-school months in the same sheet are not part of this import (ADR 0157).
8. (Nimish, 7 Dec 2026 12:19 UTC: Karthik fixes the doubtful rows in the portal, not in a file.) A row where the sheet
   disagrees with itself (its red marks and its Pending differ, or the office flagged it) is still loaded, with an open
   `fee_check` (reason in amounts and sheet row, never a name). A family with an open check gets no balance reminder.
   On the fee desk the office corrects a line with `fee_correct_charge` (one SQL function, the web and the engine both
   call it: the live line reversed, the same line charged at the new amount, a note saying why) and settles the check
   once with a comment; a check is never deleted. The 2026-27 lines are: seat token (instalment 1), 1st and 2nd
   (instalments 2, 3), the one-time fee (one_time 'admission'; corrected by reversing it only, since a one-time fee is
   charged once, ever) and pending transport (`kind = 'service'`, `service = 'transport'`). Due dates are Nimish's,
   given at the load; the sheet has none.

## Open
- Karthik brings the colours up to date (his words: recent payments are not yet marked) and confirms the sheet as of a date.
- A negative Pending (money owed back to a family) is a credit: recorded as a charge reversal with a note, or left to the office.
