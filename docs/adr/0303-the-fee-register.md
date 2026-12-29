# ADR 0303: Every fee and payment can be seen and downloaded, and advance is kept apart from dues

Status: accepted (Nimish, 29 Dec 2026: "there's no download option per se. Even if the fees have started to get recorded in the system, I'm not able to see any of those revenue line items")
Amends ADR 0282 (money by business) and ADR 0288 (the Tally page).
Goal: none, proved by packages/engine/tests/test_finance_register.py and apps/web/tests/u282-finance-books.spec.ts

## Context
- Money by business listed the fees due in a month but no payment, no receipt and no download. The Tally page was empty and hid its download, because
  no business had been given a legal entity and nobody had said whose bank takes the fees. It did not say so.
- The school's accountant asked for what each student owed and paid, money received in advance as a liability and money owed as an asset.

## Decision
1. Money by business gains every payment of the month, with its receipt, reference and what it paid for, and where each family stands.
2. "Due and unpaid" and "Paid in advance" are two figures and are never set off, in a family or across families. For each family:
   fell due - received = due and unpaid - paid in advance.
3. One Excel file, for the month or from April to the month, with three sheets: fees charged, money received, where families stand. It has a column for
   money received for a school year that has not begun, which the accounts must hold as owed teaching and not as income, and one for money that is
   for no fee yet. What fell due and what is left are the fees page's own figures (`fee_due_steps`, `fee_lines_left`), never a second sum.
4. Reversed lines and their reversals stay in the lists, so the lists add up to what was charged and received.
   The reversal of a corrected payment stands on that payment's day.
5. Money brought forward shows no day: it was loaded with a stand-in one.
6. An empty Tally file says why it is empty and where the choice is made.

## Consequences
- The file names families and children, so it is for owners only, like the page. It is made when asked for and not kept.
- What a family owed at an earlier month's end follows today's charges, discounts and reversals, not a stored picture of that day. A month lock is a later step.
- No wireframe is changed: the page gains two of the kit's tables and two figures.
