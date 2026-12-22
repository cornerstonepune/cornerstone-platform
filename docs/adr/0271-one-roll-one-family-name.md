# 0271 · One roll, one family name, one balance on the parent's Home, check-in on school days

Date: 2026-12-20 · Status: accepted (Nimish, 20 Dec 2026: "solve for all these remaining bugs" after the UI pass found them)
Goal: none — proved by apps/web/tests/u152-parent-home.spec.ts (#5, no paise), u239-day-flow.spec.ts (#4) and a live check

## Decision
1. **One roll** (`apps/web/lib/roll.ts`). On the roll = an active child in a family. Of those: in a class this year; daycare only
   (this year's programme is daycare with no grade, ADR 0194); joining next year (a later grade, no class now); no class yet (the rest,
   a record to fix). A fee year charges the children with a fee line in it; a child in a class with none has "no fee line".
   Children, Families and Fees keep their own counts (each is right) and each says, in one quiet line, how its count sits in the roll:
   "144 children in 132 families: 133 in a class, 1 joining next year, 10 in daycare only. Fees 2026-27 charge 132 children in 120
   families; 1 child in a class has no fee line." Families' "All" count is the roll's, not a count of `family_child` rows.
2. **One family name** (`pii.family_name(family)`, `pii.parent_family_name(parent)`). The family is named by its children's surname (most
   common among its active children), else by the first parent's. Families, Fees (list, drawer, family page, bank, receipts) and the
   parent's Home and receipt all read it. Before, the console used the first parent's surname and the parent's Home the first child's: in
   28 of 132 live families the first parent (usually the mother) has another surname, so one family had two names.
3. **The parent's Home says the amount once.** The head line says only that a payment is due (or "Nothing is due now. Thank you."), the
   Fees box gives the amount, the Balance chip says "due now" without it, the button says "Pay now". Money is whole rupees (`rs`):
   no ".00" on a whole amount.
4. **Check-in only on a school day.** `myCheckIn` returns nothing when today is not a teaching or changed-timing day on the school's
   calendar (Sunday, Saturday, holiday); when the calendar holds nothing from today on, Monday to Friday. The dialog says "This device",
   not "Your phone".

## Why
Nimish read Children 133, Families 144/132 and Fees 120/132 as a mismatch. All three were right, but no page said why. The family name
and the paise were plain inconsistencies. The check-in asked on a Sunday because nothing looked at the calendar.

## Consequences
- `pii.family_name` returns only a surname, never a child's own name, so it does not write a child-read to `access_log`.
- The one school address saved as "the school's Wi-Fi" on 18 Dec 02:41 UTC (8:11 IST) may be a home network: a laptop there reads as
  "at school" on a school day. Fixing it is a live data change and waits for Nimish.
- The other parent pages (Pay, Receipts list, Clubs) still print paise in places; their tests pin it. Not in this change.
