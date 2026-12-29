# ADR 0307: Every figure of the profit and loss opens to its entries, and shared costs are split as founders say

Status: accepted (Nimish, 29 Dec 2026: "yes go ahead" to shared rent split by space and shared staff by hours; "record everything against a unique identifier")
Goal: none, proved by packages/engine/tests/test_finance_entries.py and apps/web/tests/u283-finance-bills.spec.ts

## Context
- The profit and loss gave a figure and no way to see what was in it.
- Rent or a person serving two businesses sat in a Shared column, so no single business's profit was whole.

## Decision
1. One internal reading, `internal.finance_lines`, gives every fee, bill, claim, payslip and GST line with the row it comes from. The figure is its sum and the
   list is its rows, so the two cannot disagree. A test adds up every head of the whole database to check it.
2. A head on the profit and loss opens its entries on the same page: who, what for, the bill's number, the day it was paid with its reference, the amount.
   For a fee: the part counted in this period, the whole fee, and what has been received against it.
3. Shared costs are split from a month founders choose: the campuses' costs by space, people by hours, in percents that add up to 100. The office's costs
   (software, professional fees and so on) are not split. Until it is said, a shared cost stays in the Shared column.
4. The shares are the setting `finance.split`, written only by `finance_split_set`, with each change and its why in the change log.

## Consequences
- A split from an earlier month of this accounting year changes that month's columns, never its total. Once a month can be locked, a locked month will refuse it.
- The accountant's file keeps a shared cost as Shared: the split is the founders' view, not an entry in the books.
