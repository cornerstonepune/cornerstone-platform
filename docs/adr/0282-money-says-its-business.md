# 0282 · Every fee, claim and payment says its business, campus and legal entity

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "daycare is a separate PnL = kinda a separate business; so all of its receipts, etc.
should be considred accorindgly"; "have the entity also as a choice for most items"; "ensure that all of this is super well wired across fees,
daycare , expenses etc."; step 2 of the plan he approved the same day, ADR 0281)
Goal: none — proved by packages/engine/tests/test_finance_tags.py, apps/web/tests/u282-finance-books.spec.ts and a live check

## Decision
1. **The tag.** Each charge and each staff claim has a business, a campus and a legal entity (`pii.finance_tag`). The database writes the
   first as the line is made, whoever makes it, from what the line already says: a daycare booking, a club place, a route, else the school;
   the campus of that booking or club, else of the child's programme for the year; the entity its business has that day. A claim says only its
   campus, so it starts as shared.
2. **A correction is a new row** with who and why; the newest is the tag. Nobody types a business when raising a fee: a founder moves the few
   that are wrong on Money by business.
3. **The entity of the past stays.** The first entity a business is given names its lines that had none. A later change of entity is for lines
   made from then on.
4. **The split.** What a payment paid for is kept, charge by charge, when it is recorded (`pii.finance_split`). A payment's rows always add up
   to it. Money no charge takes yet waits, and is matched when a charge comes. A reversed payment gives back exactly what it had paid for; a
   reversed or reduced charge gives its extra money back to wait. What is matched and still owed is never moved.
5. **One rule of what is owed.** Balances, receipts, reminders and the parent's page are untouched and keep `fee_due_steps`. For a family the
   split never says more or less is paid than that rule does (tested on random histories). Which of two charges took the money can differ from
   the page's fresh recalculation, because the split does not change its mind.
6. **Months.** A fee sits in the month it falls due; a payment in the month it came; a later match in the month it was made, so a closed month
   does not move. A reversed or bounced payment leaves in the month it is reversed; a corrected one leaves the month it was in, because the fixed
   entry keeps its day. An opening balance (`brought_forward`) is never money that came in: its date is a placeholder.
   A claim sent back does not count, unless it was paid: it is filed again as a new claim.
7. **Where.** School setup › Finance setup › Money by business, founders only, as ADR 0281.

## Rejected
- Columns on `fee_charge` and `fee_payment`: both are never changed, and a correction must stand beside the first word.
- Asking the office for a business on each fee: the line already knows.
- Going on working the split out on each read: it gave a new answer whenever an earlier charge was added, which is why nobody could say whether a
  payment had been for daycare.
