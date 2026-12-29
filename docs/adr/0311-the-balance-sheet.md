# ADR 0311: The balance sheet comes from the same entries as the accountant's file

Status: accepted (Nimish, 29 Dec 2026: the console "generates P&L, balance sheets"; "a well-defined structure across P&L, balance sheets, everything")
Amends ADR 0288 (books from April 2027; interest was posted as a fee parents owe) and ADR 0310 (kinds of bank line were in no books).
Goal: none, proved by packages/engine/tests/test_finance_sheet.py and apps/web/tests/u311-balance-sheet.spec.ts

## Decision
1. **One set of entries.** `internal.finance_book` already made every double entry of the accountant's Tally file from the rows the console keeps. The
   balance sheet adds the same entries up, so it balances because each entry does, and it cannot disagree with the file or the profit and loss.
2. **Three blocks**: what we own, what we owe, owners' money. Which line a ledger is on is the setting `finance.sheet`. A line that falls on the other side
   (an overdrawn bank, tax paid ahead) moves there under its own name; nothing is shown as a minus where it does not belong. A ledger on no line is
   shown as "Not sorted yet", never dropped.
3. **Fees families owe and fees paid in advance are two lines**, never one difference. What is owed is what fell due and was not paid; the rest of the
   parents' ledger is in advance.
4. **Each company has a column, and one for both together**, where what they owe each other cancels out.
5. **Opening balances.** A founder types the accountant's figures for the day before the books start, once a company. They must balance or they are refused.
   Saying them again needs a reason and keeps the old ones. The month they start is also the first month that company's Tally file can be closed.
6. **Every kind of bank line names its ledger**, so owners, loans, deposits, cash, tax paid, own transfers and interest are in the books and in the Tally file.
   A claim paid back and money returned to a family post nothing: the claim and the fee desk have them already.
7. **The accountant's own entries** (depreciation, income tax) are typed as they are given, count in the profit and loss, and can be taken back with a
   reason. They stay out of the Tally file, since they come from Tally.
   A bill or a salary the bank shows was paid from the other company's account is owed between the two, in both companies' books and files.
8. **The page says what is still missing**: a company with no opening balances, fees with no company, pay not closed, bank lines not explained, any
   difference between the books' bank balance and the bank's (once every account's statement reaches the month's end), and any difference between the fees
   owed in the opening balances and what the fee desk says was owed that day.
9. It is a second reading on the Profit and loss page, not a new page. Both download as one Excel file.

## Month lock
Closing a month's Tally file (ADR 0288) is the lock: that file never changes, and whatever moves later comes once, in the next file, as a correction.
No second lock is added. The screens show the figures as they are known today.

## Known limits
- Fees are taken to have reached the account of the one company that takes them (ADR 0288), whichever account's statement shows them.
- A fee cancelled later is read as cancelled in earlier months' "fees families owe" too.
- Money moved between two accounts is one line until both ends are explained; it is nil once they are.
- Money an owner put in is under owners' money. If the accountant treats it as a loan to the company, it is to be said as a loan.
- If the books start before April 2027, the accountant must not also type those months by hand in Tally.

## Rejected
- A ledger table that every write posts to: a second copy of each fact, which can drift from the first.
