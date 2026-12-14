# 0227 — A family pays from a link, straight to the school's bank (UPI or NEFT), with no gateway

Date: 2026-12-14. Status: decided by Nimish in the thread "Collect fees by UPI without gateway charges" (14 Dec 2026,
"okay let's build it out", after the one-page plan https://claude.ai/artifact/Fwj9mbsxB2UvPNTD3jPxdb; his follow-up "can
the same link be used to also have neft as an option?" answered yes). Builds on ADR 0159 item 6 (a claim never moves a
balance), ADR 0164/0175 (sign-in links: the token's hash only, the number still the parent's), ADR 0169 (the claim's
screenshot), ADR 0142/0144 (the bank statement tally).
Goal: none — a screen and a link, proved by `apps/web/tests/u226-pay-link.spec.ts`, `packages/engine/tests/test_fee_pay_link.py` and `test_fee_tally_reference.py`; on live, by a parent opening a link from the office's reminder and the school paying no gateway.

## Context
Parents keep asking for "the link to pay". A gateway (Razorpay) takes about 2% + GST. Since 15 Oct 2026 UPI to a
merchant costs 0.4% above Rs 2,000, capped at Rs 300 (NPCI FAQ, 15 Sep 2026; education is a concessional category whose
exact rate is not confirmed), and NEFT/IMPS cost the school nothing. On live (14 Dec) `fees.pay_to` is set and
`/parent/pay` already shows the UPI id and bank account with a claim form, and the ICICI statement tally exists, yet no
parent has ever claimed and no statement was ever loaded: parents have no way to reach the page (the parent console is
not launched). The gap is the link, not the rails.

## Decided
1. **The Fees page pays, it does not only describe.** "How to pay" leads with **Pay ₹<due now> by UPI**: a `upi://pay`
   link (`lib/upi.ts`: pa = `fees.pay_to.upi`, pn = account name, am = due now with two decimals, cu INR, tn = "School
   fees <family reference>"; never `tr`/`mc`, which belong to a merchant integration the school does not have, and
   never a child's name: the note travels through two banks). On a phone it is a button that opens the parent's UPI
   app; on a wider screen the same link is a QR picture to scan. Then **Pay by bank transfer (NEFT/IMPS)**: account
   name, number, IFSC and the family's reference to write in the remarks, each with a Copy button. When due now is
   above Rs 1,00,000 the page says UPI usually stops at Rs 1 lakh a day and to use bank transfer, and shows no
   filled-in UPI button or QR (a payment of that size would fail); the UPI id stays, with Copy. Nothing is paid on
   the page; the claim form ("After you pay") is unchanged.
2. **The family's reference** is `CS-` and the first six hex digits of the family id, upper case (`CS-3FA9C1`):
   computed, never stored, so no column and no backfill. It is a hint for the office reading a bank line, never proof:
   a payment is still matched by a person (ADR 0142). Unique on live today (132 families, 132 distinct six-digit heads).
   `pii.parent_pay` gives it as `family_ref`.
3. **A pay link** opens one family's pay page without signing in: `/pay/<token>`. It is made for one parent of the
   family (the parent the reminder goes to). The token is 32 random bytes (base64url); only its sha-256 is kept
   (`parent_pay_link.token_hash`); the token exists once, inside the WhatsApp message. It lasts 14 days and opens any
   number of times in those days (a parent pays later than they read). The page shows only what paying needs: this
   school year's box, what is due now with the children's first names, how to pay, and "After you pay". Never the
   statement, receipts, the console's tabs or anything to change. A claim sent from it is the link's parent's claim
   (`pii.parent_claim_payment`, unchanged), with its screenshot; a family with five claims already waiting is asked to
   wait for the office. The page tells search engines and other sites nothing (noindex, no referrer). It is frame 6 of
   SO-care (the approved Pay page) without the console around it: no new drawing.
4. **One door each way, in the database.** `pii.office_pay_link(tenant, parent, token_hash, actor)` makes a link: only
   while config `fees.pay_link.on` is true, only for a parent of that school whose phone `pii.parent_by_phone` still
   gives back to them, always naming who made it; the parent's older live links end (one live link a parent). Only
   the engine may call it. `pii.pay_link_parent(token_hash)` → the parent, only while the switch is on, the link has
   not ended and the phone still gives back that parent; anything else → null. Only the website calls it. A changed
   phone ends the parent's pay links (the sign-in links' trigger rule). Both may read the table, as every public table (a hash gives nothing back); neither writes it except through these two doors.
5. **The switch is Nimish's "send".** Config `fees.pay_link` = `{"on": false, "days": 14}`, seeded off. While off no
   link can be made or opened, and the reminder carries no link: nothing reaches a parent until he turns it on.
6. **The reminder carries the link, made on the office's click.** The engine's `/fees/reminder` takes
   `pay_link_for` (which parent of the reminder, counted from 0) and `site` (the console's address), and answers
   `pay_links` (the switch). With the switch on and both given, it makes that parent's link and writes one line into
   that parent's message before "Warm regards": "Pay here by UPI or bank transfer: <site>/pay/<token>". The website
   asks for a link only from `/fees/<family>/whatsapp?parent=<n>` (the click); the fee desk's panel and `/fees/remind`
   point their per-parent buttons there while the switch is on. Viewing a page never makes a link. Switch off: every
   message and button is today's.
7. **The tally reads references.** First, over every open line, before any line takes a payment by its amount: a
   line whose narration or reference names a standing payment's reference (six characters or more, with a digit, as a
   whole word, any case) proposes that payment, when exactly one payment is named so and its amount is the line's. A
   reference with no digit ("online", "School fees") or one inside a longer number names nothing. Then the
   amount-and-date rule for the lines still open. A person still confirms.
8. **No gateway, no bank API now.** ICICI's own payment feed (a call when money lands) would remove the weekly upload;
   it is a later ticket once the school's bank says what it costs.

9. **Known edges, accepted.** One live link a parent: the office opening that parent's chat again makes a new link
   and ends the one already sent (the newest message is the one that works). The switch reads only a JSON `true`;
   anything else is off, never an error. The link's address is `NEXT_PUBLIC_SITE_URL`, never a request's Host (ADR
   0175 item 8); unset, the engine makes no link. The five-waiting-claims limit is a read before the insert, not a lock.

## Rejected
- **A gateway** (Razorpay, Cashfree, PhonePe): confirms payments itself, for about 2% + GST of every rupee. Not worth it for
  a few hundred bank lines a year that the tally already proposes.
- **"Open-source payment" projects**: none can move money; at most they draw a page around a bank, which this is.
- **Sending the sign-in link instead of a pay link**: it lasts 48 hours and opens once, then the whole parent console,
  which is not launched. A parent pays days after the reminder.
- **The website making the token**: the message's words are the engine's (`fees/remind.py`); a link made there needs
  no second place that knows the message.
- **A signed token with no table**: cannot be closed early when a phone changes, and needs a new secret in two places.
- **A stored family code column**: a computed one needs no migration of rows and cannot drift.

## Unverified
- Whether every UPI app accepts an amount above Rs 2,000 from a `upi://pay` link to this UPI id without a signed
  merchant intent. Test on a real phone with GPay and PhonePe before the switch goes on.
- The school's UPI id is a company account (Creducation Technologies Pvt Ltd); whether ICICI files it under the
  education MDR rate is for the bank to say.
