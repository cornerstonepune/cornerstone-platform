# 0215 — No page reads the question bank whole

Date: 2026-12-10
Goal: none — speed on live, proved by `apps/web/tests/u214-no-page-reads-the-bank-whole.spec.ts`.
Status: PROPOSED (Nimish's card asked 10 Dec 2026 13:38 UTC). Follows ADR 0214 (slim index).

## Context (live, 10 Dec)
- Live is Supabase Micro. Its disk reads 261 MB/s only while a burst allowance lasts, then 11 MB/s and 500 IOPS
  (supabase.com/docs/guides/platform/compute-and-disk). `item` is 137 MB, over a quarter of the 224 MB cache, so a full
  read always goes to disk. Pages that read it whole spent the allowance; from ~13:20 UTC every page failed (even a bare
  page answered 500 after 8 s) until it refilled. Nimish chose not to buy a bigger database (13:32 UTC) and asked for a
  systemic fix.

## Decision
- A guard, not a convention: u214 opens every page, explains every statement it sends with its own values (postgres.js
  `debug`, kept by the run's test hooks), and fails on a Seq Scan of `item` or an index/bitmap scan expected to fetch over
  5,000 of its rows from the table. Pages that still do sit on a list that may only shrink. Today, with ADR 0214, two did:
- Library / Question bank list: newest generated questions first, 50 a page. Index `item_bank_order_idx`
  (created_at desc, item_key) include the filter columns, where source = 'generated'; the page's ids are found on it first,
  the long text read for those rows only.
- Worksheet taxonomy: ~27,000 lookups of a question's cases by id. Index `item_cases_idx (id) include (case_codes)`.
- Every signed-in statement stops after 15 s (PR 1460).
- Engine batch commands yield to pages: before first reading live, a command waits while 3 or more other statements run
  or one has run over 8 s, up to 10 minutes (engine/core/quiet.py; `engine live …` never waits).

## Consequences
- A new page that reads `item` whole fails CI with the page and the statement named.
- Writes to `item` keep two more small indexes up to date (question runs; negligible).
- Not covered: correlated subqueries over item (p55 guards those), tables other than item (none over 28 MB on live).
