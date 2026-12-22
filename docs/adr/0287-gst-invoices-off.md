# 0287 · GST invoices and credit notes, off until a founder turns GST on

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "i want you to build a fully compliant stuff with all these things as switch on/off -
incl. gst etc. - possible ?"; step 5 of the plan he approved the same day, ADR 0281)
Goal: none — proved by packages/engine/tests/test_finance_gst.py, apps/web/tests/u285-finance-gst.spec.ts and a live check

## Decision
1. **Which fees.** A charge waits for a tax invoice when its business is marked taxable in Finance setup, and its entity's GST switch is on for the
   charge's month. Both are off today, so nothing waits. The answer is read from the business when the invoice is issued, not from the charge's tag
   (ADR 0282 kept it there): the accountant's answer comes after many charges were made.
2. **The tax is inside the fee.** A family owes what it owed before; the invoice says how much of it is tax. To add tax on top, the school raises
   the fee. So no balance, receipt or parent's page changes when GST goes on.
3. **One charge, one invoice.** A charge has one child, one service and one month, so its invoice is one line, and undoing it is exact.
4. **A founder issues; nothing issues by itself.** The page shows what waits and the tax in it. If that moved since the page was opened, nothing is
   issued. Each invoice is dated today and takes the entity's next number: letters/year/number (CT/27-28/0001), its own series each accounting
   year, no gaps. Credit notes have their own (CT/27-28/C0001).
5. **An invoice is what it said.** Names, address, GSTIN, code, rate and tax are kept on the row and never change. A mistake, or a charge
   reversed, is undone whole by a credit note with its why. A charge with a standing invoice is not moved to another business or entity.
6. **The code and rate are typed** as the accountant gives them. The console suggests none.
7. **Profit and loss.** The tax in an invoiced fee is taken out of income: it is owed to the government.
8. **Owners only**, and nothing is sent to a parent: a founder prints an invoice or saves it as a PDF.

What an invoice says follows rules 46 and 53 of the CGST Rules (taxinformation.cbic.gov.in, read 22 Dec 2026) for a service sold inside the state to
someone without a GSTIN.

## For the accountant before the switch goes on
- Whether daycare, clubs or transport are taxable, and each code and rate.
- Money taken in advance: tax on a service can fall due when the money comes in, before the invoice. The console has no receipt voucher.
- Fees that carry no tax, billed by an entity that is registered, may need a bill of supply. The console issues none.
- A credit note to someone without a GSTIN is meant to carry their address, which the school does not hold.
- The invoice prints a place for a signature; it is not signed by the console.

## Known limits
- A discount added after a fee's invoice is not noticed: undo the invoice first. Only the school business has discount lines today.
- A taxable fee whose entity is not said, or has GST off while another's is on, is counted on the page and not invoiced: move it on Money by business.
- A taxable fee with a discount line of its own, or of ₹50,000 or more before tax (which needs the parent's address), is shown waiting with that
  reason and is not issued.
- CGST and SGST only: a parent in another state is not told apart.
- The tax in a yearly fee leaves income in the month it falls due, while the fee is earned over the year.
- GST the school pays on bills is not claimed back here.

## Rejected
- Issuing as each charge is made: a wrong rate would number hundreds of wrong invoices, and a number is never taken back.
- A rate table by law in code: rates change by notification, and which one applies is the accountant's answer.
