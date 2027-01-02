# 0335 · An invoice can go out before its day, and for something new

2 January 2027. Status: accepted (Nimish, 2 Jan 2027: "for any parent, the capability to raise an invoice, or the capability to add like a fee"; card "Build all, families first").
Goal: none — proved by apps/web/tests/u334-one-page-a-family.spec.ts (5) and packages/engine/tests/test_fee_pay_link.py.

## Why

A pay link could go to a parent only once something was already due. Nobody could ask for the next instalment early, or for a picnic, in one place.

## Decided

1. **Raise an invoice** is a button on the family's page. The window asks what it is for (everything, or school fees, transport, or daycare and clubs alone) and up
   to which day, shows the lines that puts on it and the sum, and opens the parent's WhatsApp with the words. The office presses send there.
2. **An invoice asks for everything up to its day**, never for one line picked out of the middle. The ledger clears the oldest charge first (ADR 0161), so money
   sent for a later line would pay an older one, and the page would still ask for the line the parent thinks they paid.
3. **The link remembers** the day and what it is for (`parent_pay_link.upto`, `covers`). The pay page asks for the same lines and offers no others. A reminder
   has neither and works as before: what is due the day it is opened.
4. **Something new** is charged by its own name (`fee_add_charge` type `other`): a one-time line of this year's school fees, as often as it happens. It is charged
   first and then asked for, so the books and the message can never differ. If money paid ahead already covers it, the window says so.
5. **Its words** are their own template, `fee_invoice.whatsapp`, which a founder can edit. It says each line's day and what is left of it.
6. An invoice sent before its day waits under Open now until it is paid, or falls due and is late.

## Not decided here

GST on something new: it takes the tag school fees have. A founder changes it in Money › Reports › GST, as for any line.
