# 0130 — The maker's question counts come from their own partial index (`item_generated_counts_idx`)

Date: 2026-12-01. Status: accepted. Nimish gave the go for the index, and one plain VACUUM after it, on 2026-12-01; merging applies it to live.
Goal: none — proved by `packages/engine/tests/test_item_counts_index.py` (core) and migration
`supabase/migrations/20270224090000_item_generated_counts_index.sql`.

## Why
"This page could not load" (DatabaseSlow, the website's 8 s) reached staff 10 times in 7 days (last on 30 Nov) while making and editing
assessments. One cause: `countedSkillSets` (`apps/web/lib/queries.ts`), which the maker (`/children/assessments?make=`)
runs on every load. On live (read-only, `pg_stat_statements`): 22 calls, mean 5,910 ms, max 11,934 ms; its EXPLAIN read
17,721 pages. `item_skill_set_idx` covers `(tenant_id, skill_set_code, difficulty) where status = 'active'`, but the query
also filters `source = 'generated'`, so every counted row is checked in the table (137 MB live). Pages read is the number
to cut: live is small and often cold, and the same query's seconds swing 30x.

## Decision
One partial index holding exactly the rows the counts read and the two columns they group by:

    create index if not exists item_generated_counts_idx on public.item (skill_set_code, difficulty)
      where status = 'active' and source = 'generated';

No `tenant_id`: the query has none (the website role's policy on `item` is `USING (true)`). The query is not changed;
EXPLAIN shows the index used as it stands.

## Evidence (a fresh test database, `bin/testdb fresh`, 28,700 items, all active and generated, vacuumed)
The item half of the query, word for word, the list filled with every skill's code (`explain (analyze, buffers)`):

| | Plan on `item` | Pages |
|---|---|---|
| before | `Seq Scan on item (actual rows=28700)` | 6,015 (`shared hit=3896 read=2119`) |
| after | `Index Only Scan using item_generated_counts_idx on item (actual rows=28700)`, `Heap Fetches: 0` | 28 (`shared hit=28`) |

As a reusable plan (`explain (generic_plan)`, a plan Postgres may reuse; the site itself sends `prepare: false`, so it normally plans each time, and that plan is the one in the table): before, `Bitmap Heap Scan on item`
(through `item_skill_set_idx`, then the table); after, the same `Index Only Scan`.

Size: 224 kB (28 pages) for 28,700 rows. Live's `item` has 51,635 rows; the index holds only its active generated ones,
so about 400 kB at most.

## What it costs
- **Writes.** `item` is filled in bulk by `COPY`. Each active generated row now also goes into one more small btree of two
  short text columns; other rows do not enter it. Against a table of 137 MB and seven indexes, that is small; not measured
  on a bulk load.
- **The lock.** A plain `CREATE INDEX` takes a SHARE lock on `item`: reads go on, writes wait while it builds. The build
  reads 51,635 rows once (not timed). The repo never uses `CONCURRENTLY`, and `supabase db push`
  runs each migration in a transaction, where `CREATE INDEX CONCURRENTLY` is refused. `bin/push-migrations` puts
  `lock_timeout = '3s'` and `statement_timeout = '10min'` first in every migration: if a writer holds `item` the build
  gives up after 3 s, its transaction rolls back whole, and the script tries again, six times in all; if every try fails the
  migration fails and the website's release waits for it. Writers wait while it holds the lock, and behind its request for it: up to 3 s on each of at most six tries. Acceptable.
- **Live's visibility map.** On live, 5,029 of 17,569 `item` pages are not marked all-visible (last vacuum 12 Oct). An
  index-only scan still visits the table for rows on those pages until a `VACUUM` runs, so live will read more than 28
  pages, though far fewer than 17,721. With the planner told 71% of pages are visible, it still chose the index-only
  scan; told 0%, it chose a bitmap scan on this index. The VACUUM follows the merge, outside class hours.

## Order with gate 0
`20270223090000_g1_g4_gate0_structure.sql` (PR #965) is numbered before this. `supabase db push` refuses a local migration
older than the newest one live has recorded, and `tests/test_migration_order.py` fails CI for the same reason (ci.yml).
- Gate 0 merges first: this sorts after it, but `db/schema.sql` and the core budget line conflict and must be rebased.
- This merges first: gate 0's migration must be renumbered later than `20270224090000` before it merges, or its CI fails
  and migrate live would refuse it.

## Rejected
- Changing `item_skill_set_idx` to add `source`: a different index other queries use; replacing it means a drop and
  rebuild on live for no gain to them.
- Rewriting the query: not needed, the plan uses the index as the query stands.
- `CREATE INDEX CONCURRENTLY`: refused inside `db push`'s transaction; not needed for a table this size.

## Beside the index
The merge changes `packages/engine` (the test), so it also runs the engine's usual release: settings, papers and the
re-mark of typed answers (`deploy-engine.yml`). Marks are compared before and after.
