# 0283 · Bills and rent, and a profit and loss for each business and legal entity

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "consider reshaping everything on finance from an accounting point of view"; "daycare is
a separate PnL"; "help us map income, expenses etc. to the right entities"; step 3 of the plan he approved the same day, ADR 0281)
Goal: none — proved by packages/engine/tests/test_finance_bills.py, apps/web/tests/u283-finance-bills.spec.ts and a live check

## Decision
1. **A bill is its own record** (`pii.finance_bill`): the vendor or landlord, what for, total and the GST inside it, the day to pay by, the month it is
   a cost of, and the business, campus and legal entity that bears it. The entity is required: a bill is always made out to someone. It starts as
   the business's own.
2. **Never changed.** A bill is paid once, whole, or cancelled with a why and entered again; a paid bill is not cancelled. One vendor's
   bill number is entered once in an accounting year, and a bill without a number once for a month.
3. **Rent** is a bill made again: Repeat next month fills in the same bill a month later, and a founder checks and saves it. Nothing is raised by itself.
4. **TDS** can be kept back on a payment only while the entity's TDS switch is on in that month. No rate is worked out: the founder types what the
   accountant says.
5. **Earned, not due.** A year's instalments, and the sibling and pay-in-full benefits on them, are earned evenly over the school year's months, to
   the paisa. Next year's fees falling due in spring are not this spring's income. A service is earned in its month; admission and late fees the
   month they fall due. A reversal undoes its charge in the same months.
6. **Costs** are bills in their month, with GST in the cost (no credit is taken until the accountant says one is due), and staff claims, by their category, in
   the month they were spent. A claim sent back does not count, unless it was paid. Salaries come with the pay run, and until then the page says they are missing.
7. **Months or the accounting year**, April to March, for the school or one entity. Shared costs stand in a column of their own and are not spread.
8. **Where.** School setup › Finance setup › Bills and rent, and Profit and loss; founders only, as ADR 0281.

## Known limits
- A child who joins mid-year has the year's fee spread over the whole school year, not from the month of joining: right for the year, not for a month.
- Before June 2027 the console holds only part of the fees (daycare, after-school and transport of 2026-27 were not all loaded, and no tuition before
  June 2026), so the page says those months are incomplete.
- A spend entered both as a bill and as a staff claim counts twice; the Add a bill window says so, and claims show by category so it can be seen.
- A payment marked on the wrong bill has no way back yet.
- Furniture and equipment count in full in their month; depreciation is the accountant's, in the books.
- It is the founders' view for running the school, not the statutory accounts.

## Rejected
- Bills as staff claims: a claim is one person's spending, read by them and repaid to them; the approval ladder would show rent to staff.
- Counting tuition when an instalment falls due: April would look rich and the autumn poor.
