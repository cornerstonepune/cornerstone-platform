# ADR 0306: One list of what money is spent on, and a profit and loss in levels

Status: accepted (Nimish, 29 Dec 2026: "let's have like a proper view around gross profit of CM1, CM2, EBITDAs, PAT, etc. ... a well-defined structure across
P&L, balance sheets, everything"; "yes go ahead")
Goal: none, proved by packages/engine/tests/test_expense_heads.py and apps/web/tests/u283-finance-bills.spec.ts

## Context
- A bill was filed under one list (`finance.bill_kinds`) and a staff claim under another (`money.categories`), so the same spend showed as two costs.
- The page went from income to "left over" in one step. Furniture counted as a cost of the month it was bought.

## Decision
1. The setting `finance.heads` is the one list of heads, in order. Each head has a level and names the bill kinds, claim categories and salaries under it.
   Staff keep their own words on the claim form; the head is worked out.
2. Income, less teachers and what the children use (materials, food, buses, events) = **gross profit (CM1)**, one line. Less running the campuses = **CM2**.
   Less the office = **EBITDA**. Less depreciation and interest = **profit before tax**. Less tax = **profit after tax**, marked provisional until the accountant
   gives the year's depreciation and tax.
3. A salary says what the work is (teaching, campus, office), kept on the payslip. Educators are suggested as teaching; the founder saves it.
4. Things bought to keep, and advances to staff, are shown apart and are never a cost. The accountant's file puts them under Fixed Assets and Loans & Advances.
5. A cost whose name is under no head, or a salary whose work was not said, comes off before EBITDA as "Not sorted yet". It is never left out.
6. A month, a quarter (the first starts in April) or the accounting year, with each step's share of income.

## Consequences
- "Other" is gone from bills. "Internet & software" became "Internet & phone" (a utility) and "Software" (the office). Live had no bill, claim or salary.
- Shared costs stay in their own column until founders say how to split them; that is the next step.
- Heads are changed in the setting, by a migration. A screen for it waits until someone needs one.
