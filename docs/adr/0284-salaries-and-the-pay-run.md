# 0284 · Salaries, and a month's pay with the claims in it

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "we might also need a proper salary table ... and then each month there will be a
compensation of salary + reibursement from the expenses module etc. ensure that all of this is super well wired"; step 4 of the plan he approved
the same day, ADR 0281)
Goal: none — proved by packages/engine/tests/test_finance_pay.py, apps/web/tests/u284-finance-pay.spec.ts and a live check

## Decision
1. **A salary table of its own** (`pii.salary`), not the staff profile, which other people read. A row says what a person is paid a month, from which
   month, by which business, campus and legal entity, and why. A raise, a move or a leaving (0) is a new row; none is changed.
2. **A month's pay is opened, checked, paid from the bank, then closed.** Opening makes a draft payslip for each person with a salary. Drafts follow
   the salary table until they are closed; a month opened by mistake is dropped, drafts only.
3. **On a payslip** a founder types days not paid (the salary over the month's calendar days) and an extra with its why, below zero to take back a
   mistake.
4. **Claims are paid with the salary.** Closing takes every approved, unpaid claim of the person, marks it paid with the same day and reference, and shows
   it in a part of its own: it is money paid back, never income. A claim paid on Money first is not paid again. If the total moved since the page
   was opened, nothing closes. A paid claim can no longer be withdrawn, voided or paid again, by any path.
5. **What the law keeps back** (PF, ESI, PT, LWF, TDS, and the school's share) is a column each, and takes an amount only while that switch is on for the
   entity in that month (ADR 0281). The console works out no rate. With every switch off, pay is salary, extra and claims.
6. **Who calculates.** While switches are off there is nothing to calculate. When one goes on, Frappe HR (open source) is to fill the same columns
   through the same door. It needs a server, so it waits for Nimish's yes to the cost; until then the accountant's figures are typed.
7. **Closed is final.** A mistake is put right as an extra line the next month, so a payslip given out never changes.
8. **Profit and loss.** A closed payslip's pay and the school's share are costs of its business and entity in its month. Its claims are not counted again.
9. **Owners only**, and nothing here sends anything: a founder prints a payslip or saves it as a PDF. Pay is never written to change_log.

## Known limits
- One business a person: someone who does two is Shared until the split is asked for.
- Leave is not read from the leave page: days not paid are typed.
- A claim whose cost belongs to one entity may be paid by the entity that employs the person; the accountant's books settle that between the two.

## Rejected
- Pay on the staff profile: coordinators and the office read it.
- Our own PF, ESI and tax rules: they change by government notice, and a wrong one is the school's liability.
- A paid payroll plan (Nimish, 22 Dec 2026).
