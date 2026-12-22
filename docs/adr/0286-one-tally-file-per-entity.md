# 0286 · One Tally file per legal entity, each month

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "our system should generate the right format", "ensure the right files are generated",
"map income, expenses etc. to the right entities"; step 6 of the plan he approved the same day, ADR 0281)
Goal: none — proved by packages/engine/tests/test_finance_tally.py, apps/web/tests/u286-finance-tally.spec.ts and a live check

## Decision
1. **Tally stays the legal book; the console feeds it.** Each entity gets one file a month. A founder downloads it; nothing is sent.
2. **Tally's own layout.** The file is Excel, with the sheet names and column headings of the sample Tally publishes for vouchers ("Vouchers in
   Default Template", help.tallysolutions.com, read 22 Dec 2026), and its "Cost Allocation for" columns. Three sheets: Accounting Voucher, Ledger,
   Cost Centre. Excel, not XML, because the accountant can read it before importing it.
3. **The entries are worked out from the rows the console keeps already**, so no one posts anything. Income and cost are in the month the profit and
   loss has them (ADR 0283); money is on the day it moved. Each entry adds to zero. Each business is a cost centre.
4. **Whose bank.** Parents pay into one entity's account, whichever entity earned the fee. That entity's file owes the other its share, through a
   "Current account" ledger on both sides. A founder says whose account it is before the first month is closed, and it stays. A claim one entity
   bears and the other pays with a salary goes the same way.
5. **A founder closes a month**, in order, when nothing in it is left open: every fee and claim has an entity and the pay is closed. The file is then
   kept as it is. Whatever changes later comes once in the next file, dated its first day and marked "Correction".
6. **Before a month is closed, its file is a draft** to look at, marked so in its name and voucher numbers.
7. **The books start on 1 April 2027** (`legal_entity.books_from`), a new accounting year. No month before it can be closed.
8. **The accountant's ledger names** are typed once for each entity. A ledger with a name of theirs is not created again on import.
9. **Nobody is named.** Parents are one ledger, pay is one entry a month, a claim says only its kind. Of a typed bank reference only the number is
   taken. A vendor's name is a ledger. An entity's name stays once a month is closed, since it is a ledger in the other's books. Owners only.

## For the accountant before the first file
- Import one draft into a copy of the company in Tally. It has been read by spreadsheet programs, not yet by Tally itself.
- The ledger groups, and whether fees sit under Direct Incomes.
- Opening balances on 1 April 2027: fees owed or paid early, unpaid vendors and claims, pay owed, tax to pay, the bank and cash.
- A bill for March entered in April has only its payment in the file, so its cost belongs in March's books.

## Known limits
- GST the school pays on bills is inside the cost (ADR 0285), and GST in fees is a line of its own, not taken off each fee's ledger.
- Each entity closes by itself, so the two current accounts can differ until both have closed the same month.
- Campus is not in the file.
- Money moved between the two entities to settle up is not in the console: the accountant enters it in Tally.
- A month closed by mistake is not reopened: put it right in the next one.

## Rejected
- The console as the legal book: a company's accounting software must keep an edit log nobody can switch off, which Tally has.
- Sending entries straight into Tally: it runs on the accountant's computer.
- One file for the whole year again each month: the accountant would have to delete what was imported.
