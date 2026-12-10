# 0215 — A parent sees the family's whole fee statement

Date: 2026-12-10
Goal: the Fees tab (/parent/pay) lists every charge that has fallen due and every payment of the family, with a running balance. Tests: `packages/engine/tests/holdout/test_parent_statement_hidden.py`.
Status: ACCEPTED. Nimish, 10 Dec 2026 12:41 UTC, to "may I add one read on the live database so a parent sees every charge and
payment, not only the receipts from 9 Dec?": "yes".

## Context
- The Fees tab showed only receipts (`pii.parent_receipts`). Receipts began on 9 Dec 2026 (ADR 0165), so a family that had paid
  most of the year saw one or no rows and a sentence saying the earlier money "is counted in the total". The office's own
  statement (fee_charge + fee_payment) had no parent door.

## Decision
1. One read-only door, `pii.parent_statement(parent)` (migration `20270403090000_parent_statement.sql`), shaped like
   `pii.parent_pay`: it starts from `public.parent`, so a parent reaches only their own family; an unknown id returns nothing.
2. Rows: every charge (label, child's first name, year) and every payment (how paid, receipt number when it has one), oldest
   first, with the running balance. A reversed row and its reversal are left out as a pair; all else is counted as `fee_account`
   counts it, so the last balance equals the family's balance. Future instalments are listed with `due = false`.
3. Nothing the office writes for itself leaves the door: no notes, no `recorded_by`.
4. The Fees tab shows it as one table, "Statement", in place of the receipts-only "Payments" table: every charge whose day has
   come and every payment recorded (a cheque dated ahead too, as the year card's "Paid" counts it). Its balance runs over the rows
   shown, so the last one is what is owed today ("paid ahead" when below nothing). An instalment still to come stays on the year
   card as "Next payment" (u165 pins that a future instalment is not listed). Receipts keep their links.

## Consequences
- A live migration (functions only, no table, no data change). `migrate live` applies it on merge.
- Hidden test pins: own family only, reversals out as pairs, last balance = fee_account.balance.
