# Handoff: SO-receipt plan (numbered fee receipts)

Date: 2026-12-07 (night). Plan only: drawing, ADR 0165, one additive migration, hidden tests. Nothing changes on live
until config `fees.receipts` is set.

## Done
- design/wireframes/SO-receipt.html (office list + panel, the receipt A5, parent's list and one receipt, refusals).
  Artifact: https://claude.ai/artifact/FDWwrhkzyeSBxRcqyWfg3r
- supabase/migrations/20270308090000_fee_receipt.sql: six receipt columns on fee_payment, trigger, view fee_receipt,
  pii.parent_receipts. rules.json, table-budget.json (+6 functions), test_roles.py WEB_CALLS updated.
- tests/holdout/test_fee_receipt_hidden.py: 11 pass on a fresh schema.

## Next (tickets, after `loop approve SO-receipt` on plan/so-receipt)
1. Engine/web read: /fees/receipts list + panel (office role; educator refused), CSV for the accountant.
2. The receipt page (office and parent routes, print stylesheet) + parent's /parent/receipts list and home link.
3. "Send on WhatsApp": wa.me link with message + receipt link (reuse the fee reminder's wa_link helper).
4. Switch-on: Karthik sets fees.receipts (prefix, from, first_number) on the Fees settings; until then nothing issues.

## Blocked
- Open questions 1-4 in ADR 0165 (prefix/first number, legal name, cash book, desk link needs SO-fee-desk re-approval).
