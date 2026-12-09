# 0169 — A payment claim's screenshot is kept on the engine's disk, named by its id

Date: 2026-12-07. Status: decided by the orchestrator while seeding ticket #1136 (SO-care frame 6, /parent/pay), which
named the private store as the one decision needed before the seed. Builds on ADR 0159 item 6 (a claim never moves a
balance).
Goal: none yet — the scoreboard line is added with the SO-care slice (a parent's claim, with its screenshot, waits for the office as "Checking").

## Context
`pii.payment_claim.screenshot_id` (migration 20270303090000) names "the file's name in the private store", and the
store did not exist. The ticket proposed a private Supabase Storage bucket `payment-claims`. The repo has no storage
code, and CLAUDE.md allows an outside service only through `packages/engine/engine/adapters/`. The site already keeps
two kinds of private file, both on the engine box's own disk under the gitignored `data/` folder, sent by the site to an
engine route with the engine's key: a money claim's bill (`data/receipts`, `core/money_claims.py`, CP-78) and a
lesson's photo or voice note (`data/voice`, `w3_read/voice_store.py`). Vercel takes at most 4.5 MB in one request; the
site's server actions take 4 MB (`next.config.ts`), and `lib/bill-file.ts` already shrinks a phone's photo below 2.5 MB
in the browser before it is sent.

## Decided
1. **The screenshot is kept where a bill is: the engine's disk**, `data/claims/<screenshot id>.<ext>`
   (`packages/engine/engine/fees/claim_files.py`). No bucket, no new outside service, no adapter, no new secret: the
   same disk, backups and access as the bills and the scans. Supabase Storage was not chosen: it would add the repo's
   first storage client, a service key in the engine's environment, and a bucket to create and keep private by hand,
   for one file per claim that only the office reads.
2. **Named by the claim's screenshot id alone.** No family, child, name or reference in the path. The id is made by the
   site (a new uuid) and stored on the claim; a file is written only for a claim that exists, and only once (a second
   file for the same claim is refused, never overwritten).
3. **Order: the claim first, then its file.** The site files the claim (`pii.parent_claim_payment`, the parent's own
   family, from the session), then sends the screenshot to `POST /fees/claims/screenshot` with the engine's key. If the
   engine cannot be reached or refuses, the claim still stands and the parent is told the screenshot did not reach the
   office; the office checks a claim by its reference against the bank either way, and its desk (#1137) shows a claim
   whose file is missing as such.
4. **What is taken:** one file; a photo (JPEG, PNG, WebP, HEIC) or a PDF, by its ending and its first bytes; under 5 MB
   (the drawing's words). The browser shrinks a photo (`lib/bill-file.ts readBill`) before it is sent, so a
   phone's 5 MB photo travels well under the 4 MB server-action limit; a PDF must already be under 2.5 MB.
5. **Never in git, a log, an error's words or a URL.** `data/` is gitignored; the route and the action log nothing of
   the file, its id or the reference; a refusal's words name none of them; the parent's page never receives the
   screenshot id (`pii.parent_pay` leaves it out). The office reads a screenshot only through the engine (#1137), as a
   bill is read.
6. **The parent's page reads one door**, `pii.parent_pay(parent)` (migration 20270306100000): config `fees.pay_to`, the
   lines due now with what is still to pay on each (the family's payments cover the oldest charge first, ADR 0159 item
   6; never stored), and the family's claims with the office's reason. Lines read "Checking" while a claim waits, as
   `pii.parent_care` reads a daycare line.

## Consequences
- Nothing to create in Supabase. The engine box's `data/claims` is new and holds UPI ids and payers' names in pictures:
  it must be in the same backup as `data/receipts` (morning item for Nimish to confirm).
- A claim whose screenshot never arrived is a claim without a picture, not a lost claim.
- If the engine ever moves to a host without a lasting disk, bills, scans and screenshots move together, behind one
  adapter, in their own ADR.
