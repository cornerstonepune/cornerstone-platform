# 0229 — A bank line that names a parent's claim records the payment by itself

Date: 2026-12-14. Status: decided by Nimish in the thread "Collect fees by UPI without gateway charges" (14 Dec 2026,
decision card "Pick how a link payment should update the fee record on its own" → "ICICI e-mail alerts, auto-match").
Builds on ADR 0159 item 6 (a claim never moves a balance until accepted), ADR 0144 (the bank statement tally) and ADR
0227 (the pay link and the tally's reference rule).
Goal: none — an engine rule, proved by `packages/engine/tests/test_fee_tally_claims.py` and the hidden
`test_fee_tally_claims_hidden.py`; on live, by a pay link payment that shows as paid with no office click.

## Context
With no gateway, nothing tells the school that a parent paid. Today a link payment lands only when the office accepts
the parent's claim (UTR + screenshot) or confirms a bank line the tally proposed. Nimish wants a link payment to update
on its own. He chose the free route: the school's ICICI credit alerts (e-mail) or statement lines, matched against the
parent's own claim, and not a gateway's callback or ICICI's paid virtual accounts.

## Decision
1. **Two sources must agree.** When a bank line is loaded (`tally.load`, a statement today and an alert e-mail later),
   before `propose`, every open line (no `fee_bank_match`, no proposal) is matched against the school's `submitted`
   claims (`pii.payment_claim`). A claim is named when its reference (btrim, 6+ characters, at least one digit) is a
   whole word, in any case, of the line's narration or reference (`_names`, ADR 0227 item 7).
2. **Only an exact, single match accepts.** All of: the line names exactly one submitted claim; the claim's amount is
   the line's; the line's date is within the plan's `match_days` of the claim's `paid_on`; no other bank line of the
   school, open, matched or set aside, names that claim (the same credit arriving twice, as a statement line and an
   alert, is never money twice); no transfer or cheque payment of the school that is not a reversal and not reversed
   already holds the same reference, matched or not (a UTR already saved by hand); and the line names no other family's
   reference (a `CS-` and six hex digits that is not the claim's family's, ADR 0227 item 2: a parent who claims someone
   else's UTR is caught by the payer's own UPI note). The claims are read `for update`, so an office decision at the
   same moment waits instead of failing the upload. Then, in the load's transaction:
   `payment_claim_decide(tenant, claim, true, line amount, null, 'Bank line + parent claim (automatic)')`, which writes
   the `fee_payment` and its receipt (ADR 0165), and one `fee_bank_match (line, that payment, matched_by = the same
   words)`. Anything short of that is left exactly as today, either for `propose` or for a person.
3. **Said, not hidden.** `tally.Loaded` gains `accepted` (claims accepted by this load). The payment's `recorded_by`, the
   claim's `decided_by` and the match's `matched_by` all read "Bank line + parent claim (automatic)", so the office and
   the receipt can tell an automatic payment from one they saved. A wrong one is fixed by the existing Fix › Reverse
   (ADR 0185 item 14), like any other payment.
4. **No migration.** The engine already reads claims, decides them (`payment_claim_decide`, granted to `app_engine`) and
   writes matches.

## Rejected
- A gateway's callback: about 2% + GST a payment (ADR 0227).
- ICICI e-Collection virtual accounts (one account number per family): truly automatic, but needs bank onboarding, and
  the price is not published. Worth asking ICICI later.
- Accepting a line on the family's reference (CS-xxxxxx) or the amount alone, with no claim: one source only, and a
  wrong family is a wrong receipt.

## Unverified
- A 6+ character token with a digit that is not a UTR (a branch code, a UPI handle) could still match a claim
  that quotes it with the same amount and date; the family-reference and date checks narrow it, a person can Reverse.
- When slice 2 reads alert e-mails, only mail ICICI really sent (sender and DKIM checked) may become a bank line.
- The ICICI alert e-mail's format and which mailbox gets it (slice 2, waiting on Nimish's sample).
