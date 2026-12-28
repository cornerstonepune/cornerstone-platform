-- The answers left out of the marks are worked out once for a statement, whichever way the planner runs it.
--
-- `answer_left_out` (20270306090000) is asked as `not exists (… where x.item_result_id = r.id)` by the child's page, the
-- answers waiting to be checked, `evidence_placed` and the engine. When the tables' counts were stale (a class's papers
-- just read, or the test database), the planner took them for almost empty and rebuilt the whole view, every child's
-- class included, for each answer: 50 ms became more than 60 s, and the page timed out (28 Dec 2026).
--
-- Same columns, same rows, same rights. Its two parts are materialized, so a statement builds each once and reads it back.
-- Some web reads already did this for themselves (`left_out_now`); this does it for every reader. Written to run twice.

create or replace view answer_left_out with (security_invoker = true) as
with papers as materialized (  -- each paper's assessment and class once, not once for every answer
  select tenant_id, sheet_instance_id, child_id, assessment_key from paper_assessment
), left_out as materialized (
  select r.id as item_result_id, r.tenant_id, c.sheet_instance_id, pa.child_id,
         q.change_id, q.assessment_key, q.label, q.why, q.words, q.staff_id, q.by, q.at
  from question_left_out q
  join papers pa on pa.tenant_id = q.tenant_id and pa.assessment_key = q.assessment_key
  join capture c on c.sheet_instance_id = pa.sheet_instance_id
  join item_result r on r.capture_id = c.id and r.rid = q.rid
  join item i on i.id = r.item_id and i.template = q.template
  where public.result_slot(i.item_key, r.raw_read::jsonb) = q.slot
)
select item_result_id, tenant_id, sheet_instance_id, child_id,
       change_id, assessment_key, label, why, words, staff_id, by, at
from left_out;
