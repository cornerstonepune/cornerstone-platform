-- ADR 0258: every list of papers (lib/papers-cte.ts) looks up each paper's questions by id for their skill set and level:
-- ~6,200 lookups into `item` (140 MB live, larger than what the Micro database keeps in memory). Read from the table they
-- were 1.2 s cold on live, 17 Dec 2026, most of the Assessments list's 1.3-3 s. With both columns beside the id, each
-- lookup reads this small index only. Plain CREATE INDEX as every migration here (ADR 0214 built in seconds on live).
create index if not exists item_papers_idx on public.item (id) include (skill_set_code, difficulty);
