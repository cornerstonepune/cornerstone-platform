-- ADR 0215: no page reads the question bank (`item`, 137 MB live) whole. tests/u214 explains every page's statements; two still read
-- the table heavily on 10 Dec 2026, each now answered from a small index:
-- * the Library / Question bank list (lib/queries-bank.ts items): newest generated questions first, filtered by status, skill, level and
--   kind, then 50 shown. Sorted on the table it read every row; on this index it walks newest first and stops at the page.
-- * Worksheet taxonomy (lib/queries-taxonomy.ts): each library worksheet's questions' cases, ~27,000 lookups by id. With case_codes
--   beside the id, each lookup reads the index only.
-- Plain CREATE INDEX as every migration here (ADR 0214 built in seconds on live and blocked no reads).
create index if not exists item_bank_order_idx on public.item (created_at desc, item_key)
  include (id, tenant_id, status, skill_set_code, difficulty, fmt) where source = 'generated';
create index if not exists item_cases_idx on public.item (id) include (case_codes);
