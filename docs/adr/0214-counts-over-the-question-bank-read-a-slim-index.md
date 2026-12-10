# 0214 — Counts over the question bank read a slim index, not the table

Date: 2026-12-10
Goal: none — speed, proved by `packages/engine/tests/test_item_slim_index.py`.
Status: ACCEPTED. Nimish's card, 10 Dec 2026 12:34 UTC: "Yes, add the index" (one slim index on the questions table on live).

## Context (live, 10 Dec)
- `item` is 51,635 rows and ~140 MB: each row carries long jsonb (`spec`, `responses`), about 3 rows per page.
- Live is Supabase Micro: shared_buffers 224 MB. A seq scan of a table bigger than a quarter of that reads through a
  small ring buffer, so `item` never stays cached and every full count reads it from disk again.
- Measured read-only on a calm database: a one-column count over `item` 1.7-4.5 s; an index-only count 0.26 s;
  the bank's totals (`bankTotals`) 12.8 s; curriculum goal check a1 2.5 s. Under engine load these passed the
  page deadline (8 s): Skills and Sign-off showed "This page could not load", To review ~13 s.

## Decision
- One index `item_slim_idx (tenant_id, skill_set_code, template, difficulty) include (id, status, source, rung_code, fmt)`:
  every short column the counts filter or group by (bank totals, `item_objective`, the curriculum goal's `qs`).
  About 6 MB. No data change.

## Consequences
- Those counts become index-only scans. Queries that need `stem`, `spec` or `responses` still read the table; a
  query that only counts should name only these columns so it stays on the index.
- Writes to `item` update one more index (question runs insert a few thousand rows; negligible).
- Bigger compute (Medium, 1 GB shared_buffers) would also cache the table; left as Nimish's call.
