# 0322 — Money is what came in, what went out and what is left, and every figure opens over time

Date: 29 Dec 2026. Status: accepted (Nimish). Amends ADR 0293 (Money's tab row) and ADR 0307 (a head now opens to a page of its own).

Goal: none — a founder finds a figure for a month, a quarter or the year, opens it, sees its months, and reaches the bill or fee behind it;
`apps/web/tests/u322-money-over-time.spec.ts`, `u282-finance-books.spec.ts` and `u293-new-money-staff.spec.ts` hold it.

## Why

Nimish, 29 Dec 2026: "if someone is just looking at this money part or like this finances tab, what logic is there in each of these subtabs? I mean, there are some just random stuff, right?"; "within the money tab, each of the heads, like just say salaries, etc. This should be clickable, where we are able to then see like maybe past quarters, and like the drill down should be available"; "we should have like some options to see the P&L for the last month, last quarter, or expenses for last month"; "let's have like a proper view around gross profit of CM1, CM2, EBITDAs, PAT, etc." He saw it drawn (SO-console-rearranged) and answered "mostly approved" and "yes go ahead".

## What

1. **Five tabs, each a question.** Money in: who paid and who owes (Fees, By grade, Fee register; point 8). Money out: what was spent (What it went on, Salaries and pay, Bills and rent, Claims to approve, Claims to pay). Profit and loss: what is left (Over time, By business, Balance sheet). Bank: does the bank agree. Reports: GST invoices and the accountant's Tally files. A tab with pages of its own shows them in one second row. Receipts stays a page, found from a payment and by the search.
2. **Every money page picks its time the same way**: this month, last month, this quarter, last quarter, this year, or any month from a list. Quarters start in April. One bar draws it on every page (`period-bar.tsx`).
3. **The profit and loss runs over time**, with the period before beside it, down the levels of ADR 0306: income, gross profit (CM1), CM2, EBITDA, profit before tax, profit after tax. By business and the balance sheet are its other two views.
4. **Every head opens to one page**: the period's total, the year so far, a bar for each month or quarter, what is inside it, and the entries of the period, which add up to the total. A bar opens its month. An entry opens the family, bill or claim it comes from.
5. **Nothing entered is not a zero.** Where no costs are entered, the profit says "Not known yet". A period with a month missing is not set against another.
6. **A claim that waits is a line of My day** for the person who may approve or pay it, so approving is one press.
7. **The search opens a money page by the words a person would use**: salary, rent, electricity, balance sheet, GST, bank.
8. **One name for one place** (30 Dec, the page check, findings 22, 183 and 188). The families' fees are "Fees" in the tab, the title and every way back to them; "Families" is the People page alone. Fees by grade is a tab beside it, no longer a switch of its own above the list. Above the first family stand the year, what the fees are for, the figures, and one line to cut the list by status and grade; class, how late and who is joining wait behind "More filters". The school's roll is under the list.
9. **A question for the whole school is asked once, first.** On Tally files, whose bank account takes the fees is asked over the files until somebody answers, never once a company. A row that has nothing yet shows a dash beside the button that fills it, not a tag that says the same.
10. **Row buttons of a money table sit in the kit's own actions cell**, and every other column has a name.
11. **A page that says no looks like a page.** "Not yours to open", "Not for you" and "Nothing was changed" are drawn by one part (`Refused`), with the same top as every page. Back stands beside every path, also a longer one (`Crumbs`).

## What it costs

- Money opens on Money in, not on the profit and loss as it was drawn: five everyday fee jobs start there, each would have taken one more press, and only the founders may see the profit.
- The month's salaries take three presses through the tabs, were two (Money, Money out, Salaries and pay); the search box opens them in two ("salary"). The profit takes two, was three; approving a claim takes one, was two.
- Who may open what is unchanged. No address moved; `/setup/finance/out` is new, the home of what the school spent.
