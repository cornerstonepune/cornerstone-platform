# 0283 · A payment for daycare and clubs counts towards daycare and clubs

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026, on the card "count a parent's daycare payment towards daycare, even with older
school fees unpaid": "Yes, daycare money to daycare")
Goal: none — proved by packages/engine/tests/test_care_payment.py, apps/web/tests/u281-daycare-payment.spec.ts and a live check
Changes: ADR 0161 (oldest charge first), ADR 0174 item 5 (what "paid" means for a daycare month)

## Context
A payment cleared the oldest charge first. 30 of the 31 families with January daycare or a club also have older school fees unpaid, so a
parent who paid January daycare would have read "Not paid", been charged the late fee from the 4th and shown as not enlisted after the 10th.

## Decision
1. `fee_payment.covers` = 'care' says the money is for daycare and clubs. Every other payment is placed first, as before; this one then
   fills what is still owed for daycare and clubs, oldest first (so never a month already paid), and what is left over goes to the
   oldest charge. Never together with a year.
2. One split, `fee_due_parts`, read two ways: `fee_due_steps` (its sum, unchanged for its readers) and `fee_lines_left` (what is left of
   each charge). The daycare desk's Paid / Not paid, the late fee, the parent's Fees and daycare pages and the reminders read these.
3. The parent says what a payment is for only when both are owed; with only daycare and clubs owed it is for them. The office sees it on
   the claim, and what is owed for it. The office's own Record and Correct offer "Daycare and clubs" beside the years.
4. The receipt lists what the payment cleared, daycare first.
5. The parent's "due now" and "next payment" come from the same split as the office's list. Before, they were all due charges less all
   payments, so a payment marked for next year lowered what a parent saw as due this year.
6. The split is worked out afresh each time, as it always was. Money a daycare payment left over on a school fee moves to a daycare month
   booked later; the totals stay right.
7. The founders' split (ADR 0282) places a daycare payment by the same rule, on daycare and clubs first.

## Rejected
- Guessing from the amount: two children's months can add up to an instalment.
- Daycare always first for every payment: it would move school money the office has already explained to parents.
