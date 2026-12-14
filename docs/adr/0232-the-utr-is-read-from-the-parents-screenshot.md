# 0232 — The UTR, amount and date are read from the parent's payment screenshot

Date: 2026-12-14. Status: decided by Nimish in the thread "Collect fees by UPI without gateway charges" (14 Dec 2026:
"upi or bank reference shouldnt be asked; it should be prefilled from the screenshot"; "everywhere its written as
UTR/transaction number; and its a 12 digit number"). Builds on ADR 0169 (a claim's screenshot), ADR 0227 (the pay link)
and ADR 0229 (a bank line that names the claim records it).
Goal: none — proved by `packages/engine/tests/test_fee_claim_read.py` and the hidden `test_fee_claim_read_hidden.py`;
on live, by a real GPay, PhonePe or Paytm screenshot whose UTR fills itself in on the pay page.

## Context
A parent who paid by UPI or NEFT already uploads a screenshot with their claim, and is also asked to type the reference.
Typing a 12-digit number on a phone is where claims go wrong, and the screenshot already holds it.

## Decision
1. **The screenshot comes first.** On "After you pay" (SO-care frame 6, the pay link and /parent/pay) the parent picks
   the screenshot; the form sends it to the engine to be read and fills in the UTR / transaction number, the amount and
   the date it finds. The parent checks, corrects if needed, and sends. The reference field is labelled
   "UTR / transaction number". When nothing is read, the parent types it, as before.
2. **Read by OCR and fixed rules, not a model.** The engine's existing reader (Textract, `adapters/ocr.py`) gives the
   screenshot's text lines; `fees/claim_read.py` finds, in code:
   - the UTR: a 12-digit number labelled UTR, UPI Ref (No), UPI transaction ID, UPI reference or RRN (same line, or
     within the two lines below). A generic "Transaction ID" or "Ref No" label counts only when it holds exactly 12
     digits. With no label, the one 12-digit number in the text, only if there is exactly one. A NEFT UTR: 16 to 22
     letters and digits (both) after a UTR label. App-own ids (PhonePe's T…, Google's CIC…), 10-digit phone numbers
     and masked accounts are never taken;
   - the amount: the one value written with ₹, Rs or INR (the same value twice is one value); two different values
     give none;
   - the date: the first date written as 14 Dec 2026, 14 December 2026, Dec 14, 2026, 14/12/2026 or 14-12-2026.
   Why not a model: the repo's rule is that code computes every number, and a model can "correct" a digit; the same
   screenshot must always give the same reading.
3. **The reading decides nothing.** It is a suggestion in a form the parent sends. The claim is filed exactly as today
   (`pii.parent_claim_payment`), and money is recorded by itself only when the bank's own line shows the same UTR and
   amount (ADR 0229). A misread cannot record money; at worst the claim waits for the office.
4. **Nothing is kept.** `POST /fees/claims/read` (engine key; the site checks the parent's session or pay link first)
   keeps no file, writes no row and logs nothing of the image or the text. A PDF, a HEIC, a file the reader cannot
   open, or the reader failing returns empty fields (200), never an error the parent sees. The file the parent then
   sends with the claim is kept as before (ADR 0169).

## Considered
- A vision model (the coordinator's first suggestion): cheaper to write, but non-deterministic on digits; see item 2.
- Asking the parent nothing at all (no field): a wrong reading could then never be corrected before it is sent.

## Cost
Textract's synchronous text detection, one call per screenshot picked. I have not verified today's ap-south-1 price;
it is published per page by AWS.
