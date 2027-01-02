# 0337 · Money opens the family, and the second pages of a family's fees go

3 January 2027. Status: accepted (Nimish, 2 Jan 2027: "for any parent ... all of that should be there in like one simple place, one page, and it can't be located in so many
different places"; card "Build all, families first": "Pages that repeat a job go, once their job works on the new page").
Goal: none — proved by apps/web/tests/u147-fee-desk.spec.ts (2, 3, 5), u148-fees.spec.ts, u155-fee-check.spec.ts, u180-receipts-office.spec.ts and u185-fee-payment-fix.spec.ts.

## Why

One family's fees could be read and changed in four places: the family's page, a window over Money with three tabs, a full account behind the window, and a page of reminders.
A receipt had a page of its own. Each did part of the job, so the office had to know which one did what. Since ADR 0334 to 0336 the family's page does all of it.

## Decided

1. **A family's name on Money opens its page**, on the fee year the list shows. A row keeps one button: Remind when it is late, Open when it is not. From a filtered list,
   Next family works as it does on Families (ADR 0336).
2. **Gone**: the fee window (Overview, Fee and instalments, Payments), the full account `/fees/<family>`, the reminders page `/fees/remind` and the receipts page. Every old address
   still works: it lands on the family's page, or on the families who are late.
3. **Three windows stay, each doing one thing**: a payment whose family is still to be chosen (New, Payment from a parent), the ticked families' receipts by email, and one receipt on its
   family's page. A saved payment always lands on the family's page, its receipt waiting under Open now.
4. **A receipt's WhatsApp always goes through the site's own address**, so What happened says who opened it and when. Before, the receipt's page skipped that note.
5. **A family has one home** (`lib/entities.ts`): its page, for whoever holds `families`. On 3 Jan every role on live that holds Fees, Receipts or Daycare also holds Families.
6. **The list of families to choose from holds everyone ever charged**, not only those of one fee year. A payment could not be moved to a family charged only for next year.
   Nobody is chosen to begin with, so a payment never lands on the first family of the list by mistake.
7. **Next year shows to the fee desk before anything is charged for it**, so the first charge or bus place of a new year can be added.

## The tests

The tests that opened the removed window now open the family's page. What they prove about money, privacy and refusals is the same: who may change a line, why it was changed, that nothing is
written before Confirm, and that one reference on two families is refused. That includes the hidden test of two people changing one line at the same moment (`holdout/u155-fee-check`): its steps
follow the new page; its amounts and refusals are unchanged.

## Not decided here

The late fee's own button, and Daycare, clubs, bus as one list, come next.
