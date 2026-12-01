# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-01 · **By:** Planner (Opus, speed of the assessment screens, part B) · **Model:** claude-opus-5-5
**Branch:** plan/item-counts-index → plan PR "DO NOT MERGE without Nimish's go: …" (number in the PR list)

## Done
- Ticket #967 (part A): seed `plan/t967` pushed earlier, untouched here, no PR.
- Part B: migration `supabase/migrations/20270224090000_item_generated_counts_index.sql`
  (`item (skill_set_code, difficulty) where status='active' and source='generated'`), `db/schema.sql` dumped per ADR 0104
  (only the index changed), ADR 0130, core test `packages/engine/tests/test_item_counts_index.py` (ENGINE_CORE_MAX 231 → 232).
- Test db speed130: Seq Scan 6,015 pages → Index Only Scan 28 pages, Heap Fetches 0; index 224 kB (live ≤ ~400 kB est.).
  Red without the index: "the maker's counts (generic plan) read item as [('Bitmap Heap Scan', None)], …". Green with it.
- Query in `countedSkillSets` unchanged (EXPLAIN uses the index as it stands).

## Next (coordinator / Nimish)
- DO NOT MERGE without Nimish's go: merging runs the migration on live.
- Order: gate 0 (#965, 20270223…) merging after this one must be renumbered past 20270224090000 (tests/test_migration_order.py).
- Budget line conflicts with plan/t967's bump (231 → 233): whoever merges second rebases and adds its own +N.
- Optional, Nimish's call: `VACUUM item` on live (5,029 of 17,569 pages not all-visible) so the index-only scan skips the table.

## Don't repeat
- Test db: `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/speed130` (own db; never restart the container).
- Local `supabase db push` to the container needs TLS off; the rehearsal of the order rule did not run (not needed: CI guard exists).
