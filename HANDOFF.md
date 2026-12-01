# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-01 · **By:** Plan · **Model:** claude-opus-5-5
**Milestone:** speed of the assessment screens (part B) · **Branch:** plan/item-counts-index · **PR:** #969 (DO NOT MERGE without Nimish's go)

## State
- Tests: `tests/test_item_counts_index.py` red without the index ("…(generic plan) read item as [('Bitmap Heap Scan', None)]…"), green with it, on own test db speed130. bin/check rc 0.
- CI on #969 (commit 8cf0d8cb3): red only on u90-design-system.spec.ts /timetable (2 failed, parked on main, not ours); everything else passed. The HANDOFF-only commits after it rerun CI; not awaited.
- Last thing done: PR #969 opened: migration 20270224090000 (item_generated_counts_idx), db/schema.sql, ADR 0130, core test, ENGINE_CORE_MAX 231 → 232.
- Test db EXPLAIN: Seq Scan 6,015 pages → Index Only Scan 28 pages, Heap Fetches 0; 224 kB (live ≤ ~400 kB est.). Query unchanged.
- Part A: ticket #967, seed plan/t967 (untouched this session, no PR).

## Next step
Nimish decides on merging #969 (it applies the index to live). Before merging, if gate 0 (#965, 20270223…) is not yet merged, merge order decides renumbering: whichever of #965 lands after #969 must be renumbered past 20270224090000.

## Blocked / open questions
- Nimish: go for #969; whether to run `VACUUM item` on live (5,029 of 17,569 pages not all-visible) so the index-only scan skips the table.
- Budget line conflicts with plan/t967's (231 → 233): whoever merges second rebases and adds its own +N.

## Don't repeat
- Test db: `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/speed130` (own db; never restart the container).
- A local `supabase db push` to the container fails on TLS; the order rule is covered by tests/test_migration_order.py instead.
- `explain` of a `$1` query through psycopg needs `ClientCursor` + `generic_plan` (extended protocol binds $1).

## Files touched this session
- supabase/migrations/20270224090000_item_generated_counts_index.sql — the index
- db/schema.sql — ADR 0104 dump
- docs/adr/0130-item-generated-counts-index.md — the decision and evidence
- packages/engine/tests/test_item_counts_index.py, tests/core.txt, tests/test_core_budget.py — the core test and its budget
