# ADR 0310: Every line of the bank is held, adds up to the bank's own balance, and is explained by a person

Status: accepted (Nimish, 29 Dec 2026: "account for every single bank entry", with what is not accounted for raised so that he can give it the right head)
Amends ADR 0144 item 8 (the bank tally read money in only) and ADR 0285 (a paid bill is never cancelled).
Goal: none, proved by packages/engine/tests/test_finance_bank.py and apps/web/tests/u310-bank-both-ways.spec.ts

## Context
- The bank page kept a statement's deposits and dropped its withdrawals. A file with a line missing looked the same as a whole one.
- The same charge twice in one day was kept once.

## Decision
1. Founders list the school's bank accounts (a name, the last four digits, the company). A statement is uploaded for one of them.
2. Such a file is taken whole or not at all: every row must read, and each balance must be the one before it moved by the row's amount. A file of another
   account, or that does not say its account, is refused.
3. The page says, for each account, whether the opening balance plus everything in, less everything out, is the bank's closing balance. A gap means days are missing.
4. A payment out waits on a founders' list until a founder says what it was: bills or salaries already entered (which must add up to it to the paisa), an expense
   not entered yet (which becomes a paid bill, so the profit and loss still reads one list), or a kind that is no expense: own accounts, tax, loans, owners, deposits.
5. Money in that is no fee is named the same way. Interest, money back from vendors and other income count in the profit and loss; the rest do not.
6. The kinds are the setting `finance.bank_kinds`. A vendor's next payment starts from their last bill.
7. A bank line never changes. What was said of it can be undone, saying why; an expense it made is then
   cancelled, and a bill it marked paid is open again. That is the one way a paid bill changes.
8. Money out is read only by founders, because it carries salaries. The office uploads the file and works on the fees in it, as before.

## Consequences
- Money in with no payment is still the office's list. One deposit that is two families' fees cannot yet be matched to both, and a line the office set aside
  cannot go back to being a fee. Both come next.
- A payment that is part loan and part interest is one kind for now.
- A school with no account listed uploads as before: deposits only, no balance check.
