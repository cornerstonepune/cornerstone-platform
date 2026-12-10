-- 10 Dec 2026, ADR 0203 item 4: a wrong answer worked back to the step it went wrong at, from the person's reading.
-- `engine report work-back` fills it with `assess/work_back.py` (code, not a model): {reading, code, step, steps, stopped},
-- or {reading} when no named mistake explains the answer. It is recomputed when the reading changes (`reading` differs).
-- The report shows the arithmetic from it; nothing else reads it. Undo: drop the column.
alter table item_result add column if not exists work_back jsonb;
comment on column item_result.work_back is 'ADR 0203: the step a wrong answer went wrong at, worked back from the person''s reading by engine/assess/work_back.py; {reading} alone when no named mistake explains it.';
