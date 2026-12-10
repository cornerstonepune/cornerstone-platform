-- ADR 0214: counts over the question bank read a slim copy of item's short columns, not the 140 MB table.
-- item rows carry long jsonb (spec, responses), ~3 per 8 KB page; live's shared_buffers (224 MB, Micro) is too small to
-- keep the table cached, and a seq scan of a table over a quarter of it uses a small ring buffer, so every full count
-- read item from disk again (live, 10 Dec: 1.7-4.5 s for a one-column count, 12.8 s for the bank's totals, 39 s for the
-- curriculum goal check d5). This index holds every row's short columns, so those counts are index-only scans.
-- Plain CREATE INDEX as every migration here: it blocks writes to item (never reads) while it builds.
create index if not exists item_slim_idx on public.item (tenant_id, skill_set_code, template, difficulty)
  include (id, status, source, rung_code, fmt);
