# ADR 0252: Receipts for payments made before receipts began, and receipts sent by email and WhatsApp

Status: accepted (Nimish, 17 Dec 2026 07:36 UTC, decision card "Issue receipts for the 125 payments made before 9 Dec?":
"Issue all 125, E series"; ask, 07:27 UTC: "generates receipt there for the amount there and there is an option to share it on
whatsapp / email")
Goal: none — proved by packages/engine/tests/test_fee_receipts_earlier.py and, on live, `engine fees receipts-earlier`
Amends: ADR 0177 item 2 ("no receipt is issued for it"), ADR 0165 (receipts only from `fees.receipts.from`)
Screens: SO-receipt (receipt says "as per school records"; WhatsApp per parent, Email to parents, Email me a test; new Send page)

## Context
Receipts were switched on for payments dated from 9 Dec 2026. On 17 Dec live held 125 standing payments with no receipt
(₹1,18,01,260): 120 brought forward from the 2026-27 Fee Tracker (ADR 0177: one per family, no date, mode or reference,
dated 1 Jun 2026 by the load) and 5 transfers dated 26 Nov to 4 Dec that the office recorded on 9 Dec. Parents need a
receipt for what they paid, by WhatsApp and email. `fee_payment` is append-only, so receipts cannot be added to those rows.
While checking, `internal.receipt_applied` was found to count a charge reversal as credit while the reversed charge stayed
owed: for every family whose fee was corrected (29 repriced on 16 Dec) a payment would be listed against later lines.

## Decision
1. **A separate book for earlier payments**: table `fee_receipt_earlier`, one row per payment, never changed. Its own series
   `<prefix>/<fy>/E<seq>` (CS/26-27/E0001…): the main CS/26-27 book keeps only payments numbered the day they were recorded,
   so it stays a dated, bank-traceable book. Brought-forward payments first (in the order they were loaded), then the older
   transfers by date. A reversed payment or bounced cheque gets none. `internal.fee_receipts_earlier(tenant, actor)` is the
   only door that issues them; `internal.fee_receipts_earlier_dry(tenant)` lists what it would. A second run adds only new ones.
2. **One receipt per payment**, listing what it paid. A brought-forward payment lists exactly the paid lines the same load wrote
   (same created_at, ADR 0177 note); its amount must equal them or it is listed with why and skipped, never stopping the rest.
   Splitting a lumped payment into one receipt per instalment would invent separate payments.
3. **Nothing invented**: a brought-forward receipt says "As per school records" and "Received on or before <the day the school's
   records held it>" (`basis` = 'school_records', `known_by`); no date, mode or reference. No "balance after" on an earlier
   receipt (the family's balance then is not known). Each earlier receipt says it was issued after the fact.
4. The view `fee_receipt` reads both books (two columns added at its end: basis, known_by). `pii.parent_receipts` returns them;
   `pii.parent_statement` names either number.
5. `internal.receipt_applied` leaves a reversed charge and its reversal out together, and each line carries its fee year.
6. **Sending**: `fee_receipt_send`, one row per receipt, parent and way. WhatsApp: the office's button opens the parent's chat
   with the receipt's words (wa.me, through `/fees/receipts/whatsapp`, which notes it was opened); nothing is sent by the site
   (Nimish, 9 Dec: no automatic WhatsApp). Email: queued by the office (one receipt, or "Email all not yet emailed" on
   /fees/receipts/send), sent by the engine with the receipt as an A5 PDF (`fees/receipt_pdf.py`) as PARENT_MAIL_FROM: the
   office's press sends the first batch (`POST /fees/receipts/send`), the `receipt emails` workflow the rest every 10 minutes.
   Config `fees.receipt_email.on` (false by default) gates every email to a parent; "Email me a test" goes to the person
   pressing it whatever the switch.

## Consequences
- 125 receipts on live once run; the main book still starts at CS/26-27/0001.
- Switching emails on is an owner's step after a test email has been read (Nimish's OK per real send).
- Families with no email on file get WhatsApp only (3 of the 120 on 17 Dec); listed on the Send page.

## Amendment, 17 Dec 2026 (Nimish): receipts live at the family, and the PDF is an official receipt

- No list page of receipts and no Send page. The Fees family table has a Receipt column: the family's newest standing
  receipt (a link to it), `+N` for older ones (Details › Payments), and WhatsApp and Email beside it. Details › Payments
  offers the same per receipt. Ticked families on Fees: "Email receipts" queues every standing receipt of those families.
  `/fees/receipts?r=<no>` still opens one receipt (send, email me a test, print); any other address there goes to `/fees`.
- WhatsApp still only opens the chat with the words filled in (no automatic WhatsApp, 9 Dec); the PDF travels by email.
- The PDF carries the brand lockup (engine/fees/receipt_logo.svg, a copy of docs/brand), a letterhead from config
  `fees.receipt_header` {"lines": [...]} and the signatory's signature from config `fees.receipt_signature`
  {"png": base64, "name": ...}. The signature lives only in the live database (never git, never the public site); what
  config lacks (legal name, address, PAN) is left off, never made up. The PDF is drawn when sent, so all 125 E receipts
  get the new look with the same numbers.
