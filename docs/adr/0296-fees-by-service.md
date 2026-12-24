# 0296 · School fees, transport, daycare and clubs are separate accounts

Date: 2026-12-24 · Status: accepted (Nimish, 24 Dec 2026: "can we separate out fees and transport and daycare everywhere - in terms of
representation, pending fees, receipts etc."; on the card "Give a separate receipt for each of school fees, transport and daycare?":
"Separate receipts")
Goal: none — proved by packages/engine/tests/test_fees_by_service.py, apps/web/tests/u297-fees-by-service.spec.ts and a live check
Changes: ADR 0161 (oldest charge first), ADR 0165 (one receipt a payment), ADR 0283 (a payment for daycare), ADR 0282 (the founders' split)

## Context
A family's money was one pot: one balance, one "due now", one receipt that could mix an instalment with the bus. A parent who paid the bus
could read that it had gone to an older school fee.

## Decision
1. Every charge is one of four: school fees, transport, daycare, clubs (`fee_service`, one place). Every screen of the office and the
   parent, and the reminder, shows what is owed, paid and late of each on its own. A year stays its own block (ADR 0283's follow-up,
   24 Dec); two years, or two of the four, are never added up as one.
2. A payment is for one of three: school fees, transport, or daycare and clubs (`fee_payment.covers`; daycare and clubs are paid together,
   as ADR 0283 has it). It fills that one first, oldest charge first; only what is left over goes to the rest.
3. One transfer for several is recorded as a payment for each (`fee_payment_add`), so each has its own receipt; the later ones name the
   first (`part_of`). When nobody says what it is for it is shared out oldest first, as before. Reversing, correcting, a cheque clearing
   or bouncing, and the bank tally act on the whole transfer.
4. A receipt's title and its "still to pay" are of the thing it is for. The parent says what a payment is for when more than one is owed.
5. Nothing recorded before is changed: those payments keep no `covers`, count exactly as they did, and their receipts keep their number,
   title and lines. The view reads what they were for from their own lines (`fee_receipt_services`).

6. `fee_payment.receipt_covers` says which receipts are of one thing: a daycare payment's receipt from before this (ADR 0283) has `covers`
   too, but its balance is the whole family's, so it keeps its old title and words.

## Known and left
- A payment named for one thing and larger than what is owed of it puts the rest on the oldest other charge, and that rest moves again when
  the next payment comes (ADR 0283 item 6, so that a prepaid month still finds its booking). A later receipt's lines can then differ from
  the account. Totals stay right, and one transfer shared out by `fee_payment_add` never does this.

## Rejected
- Splitting payments already recorded: it would cancel receipts parents hold.
- One receipt with a section for each: Nimish chose separate receipts.
- A column for each service in the Fees list: 18 of 131 families have more than school fees; the balance names each only for them, and a
  tag shows one of them alone.
- `pii.parent_fee_years` is no longer read by the site. It stays until the site that reads it is gone from live; drop it in a later migration.
