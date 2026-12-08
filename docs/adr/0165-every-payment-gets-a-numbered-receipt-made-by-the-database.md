# 0165 — Every payment gets a numbered receipt, made by the database when the payment is recorded

Date: 2026-12-07
Status: PROPOSED (drawn unattended on 7 Dec night by the "next slices" thread at the coordinator's request; Nimish
approves by `loop approve SO-receipt`, and answers the open questions below). Nothing changes on live until the office
switches receipts on with a setting (item 6).
Goal: none — the sentences proposed for `scoreboard.json` are in "Sentences" below; each goes in when Nimish agrees it.

## Context
School-OS records every payment (`fee_payment`: the desk, the bulk upload, an accepted daycare claim) but gives the
parent nothing back. Today the office writes a paper receipt for cash (its number is typed as the cash reference) and
nothing for a transfer; parents ask on WhatsApp whether money arrived. The 2027-28 seat booking (Rs 25,000 a child, due
15 Dec 2026) is the first large wave of payments. school-os.md §6 left receipts "not tonight".

## Decision
1. **A receipt is the payment, not a new table.** `fee_payment` gains six nullable columns (`receipt_fy`, `receipt_seq`,
   `receipt_no`, `receipt_words`, `receipt_applied`, `receipt_balance_after`) filled by a BEFORE INSERT trigger. A
   payment is already never changed (statement trigger, ADR 0144), so a receipt can never be edited, and every door
   that writes a payment issues one without its own code. No session or page writes the columns; the trigger refuses
   a hand-written one.
2. **Numbers**: `<prefix>/<financial year>/<4 digits>`, e.g. `R/26-27/0042`. The year is April to March of `paid_on`
   (the accountant's year, not the school year). Gapless: the next number is read under a transaction lock, so a
   rolled-back payment takes its number back. Never reused: a cancelled receipt keeps its number.
3. **Money in only.** A reversal (negative payment) gets no receipt; it cancels the receipt of the payment it reverses.
4. **Status is worked out, never stored** (`fee_receipt` view): `issued`; `cheque_waiting` (a cheque with no cleared or
   bounced event; the receipt says "subject to the cheque clearing"); `cancelled`, with why (`reversed`, `bounced`) and
   the day.
5. **What it paid** (`receipt_applied`): oldest charge first by due date, a benefit or reversal counted as credit given
   before; anything past every charge is "Advance". Kept as it was that day: a later charge never rewrites an old
   receipt. Allocation is still not stored anywhere else; this snapshot is the receipt's, not the ledger's.
5a. **Must follow ADR 0161 (fee years, PR for #1154, branch `plan/t1154`, not merged on 7 Dec night).** That ADR
   decides how a payment fills charges across years: a payment marked for a year (`fee_payment.plan_id`) fills that
   year first; otherwise the oldest due date first, benefits and reversals netted on their date (`fee_due_step`). This
   plan's `internal.receipt_applied` is the simpler rule (benefits as credit up front, no year mark). Before this plan
   merges, and after #1154's migration is on main, `receipt_applied` becomes the difference between `fee_due_step`
   coverage after and before the payment, so the receipt and the year balances can never disagree. The hidden tests'
   allocation cases change with it; numbering, cancellation, words and the parent's reach do not.
6. **Switched on by a setting**, config `fees.receipts` = `{"prefix", "from", "first_number"}`. No setting, or a payment
   dated before `from`: no receipt. `first_number` applies only in the year receipts start (to continue the paper book
   once); every later year starts at 1.
7. **Nothing is sent by the system.** The office's "Send on WhatsApp" opens WhatsApp (wa.me) with the message and the
   receipt's link written; a person presses send. The link opens `/parent/receipts/<no>` behind the parent's usual
   sign-in; a parent reaches only their own family's receipts (`pii.parent_receipts`), and a number that is not theirs
   reads the same as one that does not exist.
8. **Print, not a PDF library.** The receipt page has a print stylesheet; "Save as PDF" is the browser's print.
9. **Screens**: `/fees/receipts` (office list + the receipt in the right panel), `/fees/receipts/<no>` and
   `/parent/receipts/<no>` (the receipt), `/parent/receipts` (the parent's list). Drawing `SO-receipt`.

## Open questions (for Nimish and Karthik; settings, not code)
1. The prefix and whether numbering continues the paper receipt book (`first_number`). Drawn as `R`, from 1.
2. The legal name and address printed (drawn: Cornerstone Gurukul, Creducation Technologies Pvt Ltd, Pune — the bank
   account holder in `fees.pay_to`). Is a PAN or any registration number needed on it? Unverified: school tuition is
   generally outside GST in India, so no GST line is drawn; Karthik or the accountant should confirm.
3. Does the office still type a cash book number once the system numbers receipts? Drawn: yes, until they stop the book.
4. The fee desk's drawer (SO-fee-desk, approved) has no "receipt" link; adding one is a change to that screen and needs
   its re-approval. Until then the office reaches receipts from `/fees/receipts`.

## Sentences (proposed for scoreboard.json, slice `fee-receipts`)
- Every payment recorded from the day receipts start has one receipt with its own number, in order, never reused.
- A reversed payment or a bounced cheque cancels its receipt; the receipt keeps its number and says why.
- A parent can open and save every receipt of their own family, and no other family's.

## Why
Least code: no table, one trigger, one view, one parent door; the money rules live where every door shares them. The
hidden tests (`tests/holdout/test_fee_receipt_hidden.py`) hold numbering, gaps, cancellation, allocation, words and the
parent's reach.
