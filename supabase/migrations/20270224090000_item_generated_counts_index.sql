-- ADR 0130: the maker's question counts (apps/web/lib/queries.ts countedSkillSets) filter item on status = 'active' and
-- source = 'generated'; item_skill_set_idx knows only status, so every counted row was checked in the 137 MB table.
-- This index holds exactly the rows the counts read and the two columns they group by, so Postgres answers from the
-- index alone (a fresh test database: 6,015 pages read before, 28 after). Plain CREATE INDEX, as every migration here:
-- it blocks writes to item, never reads, while it builds (not timed on live); bin/push-migrations gives up after 3 s of
-- waiting for that lock and tries again.
create index if not exists item_generated_counts_idx on public.item (skill_set_code, difficulty)
  where status = 'active' and source = 'generated';
