# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-01 · **By:** Planner (Opus, speed of the assessment screens) · **Model:** claude-opus-5-5
**Branch:** plan/item-counts-index (this file only so far; no PR yet)

## Done
- Ticket #967 (size:small): `edit_paper.bank()` topics + skills as `exists`. Seed `plan/t967` pushed, not merged, no PR.
  Visible `tests/test_bank_dropdowns_read_little.py` (core; budget 231 -> 233), hidden `tests/holdout/test_bank_dropdowns_hidden.py`.
  Red on today's code: "AssertionError: opening the dropdowns read 49084 of 28700 drawable questions". Green with the rewrite (checked locally, reverted).

## Next (part B, this branch; context ran out before any file was written)
- Migration `supabase/migrations/20270224090000_item_generated_counts_index.sql` (20270223 is taken by plan/g1-g4-gate0):
  `create index item_generated_counts_idx on public.item (skill_set_code, difficulty) where status = 'active' and source = 'generated';`
- EXPLAIN on a fresh test db (28,700 items), query exactly as countedSkillSets sends it (text[] param, custom AND generic plan):
  item side Seq Scan 6,015 pages -> Index Only Scan, Heap Fetches 0, 28 pages. Index 224 kB (28 pages); live (51,635 rows) est. <= ~400 kB.
  The query needs no change. The web role's policy on item is USING (true), so nothing is added to it.
- ADR 0130 (free on every branch/PR as of 2026-12-01; recheck): index; live has 5,029 of 17,569 item pages not all-visible (last vacuum 12 Oct)
  so index-only still visits those until a VACUUM; nothing run on live. Plain CREATE INDEX: the repo never uses CONCURRENTLY and supabase db push
  runs each migration in a transaction (CONCURRENTLY would fail); SHARE lock blocks item writes for the build only (sub-second at 51k rows), reads go on.
  Write cost: one more small btree on COPY bulk loads, only for active generated rows.
- db/schema.sql: ADR 0104's pg_dump, but against your own database (`speed130` in cornerstone-loop-pg, already built by bin/testdb fresh), not `postgres`.
- Test (core, bump ENGINE_CORE_MAX; conflicts by one line with plan/t967's bump: whoever merges second rebases): generic-plan EXPLAIN shows Index Only Scan using item_generated_counts_idx.
- DO NOT MERGE (migration reaches live; waits for Nimish). Main red on u90-design-system /timetable is parked, not ours.

## Don't repeat
- Test db: `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/speed130` (own db; never restart the container).
