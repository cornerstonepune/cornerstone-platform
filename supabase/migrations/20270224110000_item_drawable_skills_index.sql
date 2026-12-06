-- ADR 0136: planning or making an assessment lists the skills a paper may be drawn from (w2_print/shelf.py `_catalog`),
-- and to learn which registry skills each one's questions use it read every active question of the 137 MB table, on
-- live 72,719 pages and 10.4 s once; the page gives up at 8 s. These are the columns that list and `drawable_item`
-- read, so both are answered from the index alone. Plain CREATE INDEX, as every migration here: it blocks writes to
-- item, never reads, while it builds; bin/push-migrations gives up after 3 s of waiting for that lock and tries again.
create index if not exists item_drawable_skills_idx
  on public.item (skill_set_code, tenant_id, difficulty, fmt, template) include (skill_codes)
  where status = 'active';
