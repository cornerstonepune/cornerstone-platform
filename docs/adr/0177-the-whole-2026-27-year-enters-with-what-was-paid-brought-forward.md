# 0177 — The whole 2026-27 year enters, with what was paid brought forward

Date: 2026-12-08
Status: ACCEPTED in principle (Nimish, 8 Dec 2026 06:49 UTC, decision card "Load the full 2026-27 fees and payments so
every family shows?": "Load full year from Fee Tracker"). The steps below are this ADR's proposal for how.
Goal: none — a one-off data load; proved by `engine fees check year-balance` after the load
Amends: ADR 0158 item 1 ("2026-27 balances enter as what is still owed"; "nothing paid is invented as a fee_payment").
Needed by: ADR 0176 (the desk reads by grade): a year holding only debts reads 0% collected.

## Context
On 7 Dec the 2026-27 year was loaded as the Fee Tracker's red cells only (Nimish: red = unpaid): 96 children in 88
families. The 34 children whose cells were all black (paid), and every paid cell of the others, are not in the fee
account, so the desk lists 88 families for 2026-27 and cannot say what the year billed or collected. The sheet has the
year's applicable amounts (columns O..R: one-time fee, seat token, 1st, 2nd instalment) and, by font colour, which are
paid; it has no payment dates or references.

## Decision
1. **Every paid (black, non-zero) cell becomes a `fee_charge`** in the copied 2026-27 plan, of the same kind and label as
   the red cells got (ADR 0158), note "2026-27 fee tracker, paid, sheet row <n>", **due 1-Jun-2026** (the year's start),
   not 30-Nov like the red lines: a family's paid lines are then its first due step and the brought-forward payment
   clears exactly them, so a child's collected on the desk by grade (ADR 0176, pro rata within a step) is its own and
   not an average over siblings. Red cells already loaded are left as they are. **A paid cell the child already holds
   as a live line of the same kind (one-time code or instalment number) in the plan** (red on 7 Dec, black since) is
   not charged again: it is listed by sheet row, "<cell> paid on the sheet, owed here", so the office records the
   payment or checks it was recorded. The run's other cells still load.
2. **What was paid enters as one brought-forward payment per family**: `fee_payment` with route **'brought_forward'** (new; not "carried": the school's words rule keeps that word out of every string a person may read), amount =
   the family's paid lines added by the run, `plan_id` = the 2026-27 plan (it clears that year, ADR 0161 item 5),
   `paid_on` = 1-Jun-2026 (the same date as its lines), reference "Fee tracker AY 26-27" (from the year label), note "brought forward from the fee tracker". It is not a real
   bank movement: the bank tally never matches it, no receipt is issued for it, and the record-payment and upload forms
   never offer the route. A brought-forward payment is reversed like any other (append-only, ADR 0144).
3. **Command** `engine fees carry-paid <csv> [--load]`: dry run by default, counts and sheet rows printed, never a name
   (the CSV holds names: made on Nimish's Mac from the .xlsx, never in git or a log). Children are found exactly as
   `fees carry` finds them (`pii.find_children` + `pii.read_child`, logged). A child already holding a "paid" line in
   the plan is left alone, so a second run adds nothing. Refused rows are reported by sheet row, as before.
4. **Migration**: the `fee_payment.route` check gains 'brought_forward'; nothing else changes. Readers that list payments by
   route (bank tally, receipts, upload duplicate check) are checked in the same ticket, and pages that show a route
   (the family page, the record drawer) say "Brought forward".
5. **Live load** is Nimish's step on his Mac (numbered paste blocks): dry run first, its counts sent to him, then
   `--load` only on his go. The reminder click-list is unchanged by the load: balances (red) do not move.

## Consequences
- 2026-27 then lists every family with a 2026-27 charge (about 130; the 5 sheet rows not in the family record stay out
  until added). Collected for 2026-27 = brought forward plus anything the office records after.
- Transport is not carried: the transport tab is filtered to pending, so its paid part is not known. Daycare and
  after-school are outside the year plan (ADR 0157).
- The sheet's colours lag recent payments (Karthik, 7 Dec): a cell paid but still red stays owed until the office records
  the real payment, as today.
