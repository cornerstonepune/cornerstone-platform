# 0158 — 2026-27 balances enter the fee account as what is still owed

Date: 2026-12-07
Status: PROPOSED. Nimish asked for it on 7 Dec 2026 ("I want us to embed this year fees also ... how this can then be used to track
the parents for this year in terms of the remainder fees"; year confirmed as 2026-27, the "AY 26-27" tab). Reverses ADR 0141 item 1
("2026-27 stays as it is; every family starts at zero").
Goal: none — proposed; a scoreboard line is added when Nimish agrees.

## Context
The school's 2026-27 fees live in the office's fee tracker sheet (tab "AY 26-27"): per child the applicable fee after adjustments,
the one-time fee for new joiners, the seat token, the 1st and 2nd instalments, what was paid of each, and a Pending total. The
platform holds 2027-28 only (raised on live 7 Dec). From December a family can owe on both years at once.

The sheet has totals per instalment but no payment dates, routes or references. Its adjustments are case by case and do not follow
the 2027-28 rules (sibling percent, cap).

## Decision (proposed)
1. A `fee_plan` for 2026-27 holds the year's dates only; its charges are **copied amounts**, never computed by the 2027-28 rules.
2. Per child, only the **unpaid** lines become `fee_charge` rows (seat token, one-time fee, 1st, 2nd instalment), each with its
   original due date and a note naming the sheet row. Paid lines are kept in the import's log, not as `fee_payment` rows:
   an invented payment with no date or reference would poison the bank tally.
3. The import refuses a child whose unpaid lines do not add up to the sheet's Pending, a row with #N/A, and a row with no grade, and
   lists them for the office. Children are matched to the family record by a list Nimish and the office tick; no match on a guess.
4. Dry run first on a copy of the database; the live load is the paste-block route of 7 Dec, after Nimish's go.
5. From the day of the load, every 2026-27 payment is recorded on /fees; the sheet stops being the record.
6. The 2026-27 daycare and after-school months in the same sheet are not part of this import (ADR 0157).

## Open
- The office confirms the sheet as of a date before the load (many 2nd instalments look unrecorded rather than unpaid).
- A negative Pending (money owed back to a family) is a credit: recorded as a charge reversal with a note, or left to the office.
