-- A question can be left out of an assessment's marks (ADR 0168, drawing S22 R9a/R9b). Nimish, 7 Dec 2026: "if a student
-- left something blank because the representation of the question was not clear, but the student got the concept right,
-- there should be an option also for a question to be not considered in the final marking" (the lattice boxes 5a-5d).
--
-- The word is the educator's, for the whole assessment (every child's paper of it, signed off or not, and any paper of it
-- read later), and it is kept where every other such word is kept: the one history log. No table is added (the budget
-- stays): a leave-out is a `change_log` row, table `assessment`, op `leave_out`, row_id the assessment's key (as its name
-- is, op `name`); "Put back" is a later row, op `put_back`, for the same question. The newest row for a question stands,
-- and both stay (who, when, why). The engine writes them (`w3_read/leave_out.py`, ticket 9a); this file is the reading side:
--
--   * `paper_assessment`: which assessment each paper is, by the very key the website builds (assessment-key.ts, and
--     weekSql/setKeySql in lib/queries-papers.ts): kind~class~week~set. One definition in SQL, so a view can match on it;
--     ticket 9b holds a test that it equals the website's key for every paper.
--   * `question_left_out`: the questions left out now (the newest word on each is `leave_out`). A question is named by
--     its number on the page (`slot`, as `result_slot` gives it), its box (`rid`) and its kind of question
--     (`item.template`), so a paper drawn for each child (each its own item rows) is matched by the same question at
--     the same place, never by a different kind of question that happens to sit at that number.
--   * `answer_left_out`: every answer those questions cover, on every paper of the assessment, with who, when and why.
--   * `evidence_placed` (the one door the maths graph, levels and child_skill_state read written answers through) and
--     `item_stat` (a question's own right rate) leave those answers out. Same columns, one more condition each. The
--     evidence rows themselves are untouched (append-only, rule 4): put back, the answer counts again.
--
-- Nothing here writes. ADDITIVE ONLY: three new views, two views given one more condition. Written to run twice.

-- ------------------------------------------------------------------ which assessment a paper is

create or replace view paper_assessment with (security_invoker = true) as
select p.sheet_instance_id, p.tenant_id, p.child_id, p.kind, p.section, p.week, p.set_key,
       concat(p.kind, '~', coalesce(p.section, ''), '~', coalesce(p.week, ''), '~', coalesce(p.set_key, '')) as assessment_key
from (
  select si.id as sheet_instance_id, si.tenant_id, si.child_id,
         coalesce(si.kind, 'earlier') as kind,
         -- a child's copy is its class's, a spare its own class's (papersCte)
         coalesce(si.section, ch.section) as section,
         -- the week as people name it: its ISO label, or an old paper's own label (weekSql)
         coalesce(to_char(coalesce(si.week, t.week), 'IYYY-"W"IW'), si.key ->> 'week', t.key ->> 'week') as week,
         -- the skill set or worksheet; none for a class's home assessments and chosen papers (setKeySql)
         case when coalesce(si.kind, 'earlier') in ('focus', 'custom') then null
              when t.skill_set_code is null and si.key ? 'areas' then 'areas:' || (si.key -> 'areas')::text
              else coalesce(t.skill_set_code, t.id::text) end as set_key
  from sheet_instance si
  join sheet_template t on t.id = si.sheet_template_id
  left join child_now ch on ch.id = si.child_id
) p;

comment on view paper_assessment is
  'Which assessment each paper is (ADR 0168): kind~class~week~set, the key the website builds (assessment-key.ts, weekSql and setKeySql in lib/queries-papers.ts). Change the three together.';

-- ------------------------------------------------------------------ the questions left out now

-- question_left_out reads only change_log's assessment rows; every mark count asks it, so it gets its own small index
create index if not exists change_log_assessment_idx on change_log (tenant_id, row_id, at desc) where table_name = 'assessment';

create or replace view question_left_out with (security_invoker = true) as
select l.id as change_id, l.tenant_id, l.row_id as assessment_key,
       l.after ->> 'slot' as slot, l.after ->> 'rid' as rid, l.after ->> 'template' as template,
       l.after ->> 'label' as label, l.after ->> 'why' as why, l.reason as words,
       l.staff_id, l.origin as by, l.at
from (
  select distinct on (c.tenant_id, c.row_id, c.after ->> 'slot', c.after ->> 'rid', c.after ->> 'template') c.*
  from change_log c
  where c.table_name = 'assessment' and c.op in ('leave_out', 'put_back')
  order by c.tenant_id, c.row_id, c.after ->> 'slot', c.after ->> 'rid', c.after ->> 'template', c.at desc, c.id desc
) l
where l.op = 'leave_out';

comment on view question_left_out is
  'The questions left out of an assessment''s marks now (ADR 0168): the newest change_log row (table assessment, op leave_out or put_back) for each question of an assessment, where it is leave_out. after: slot, rid, template, label, why, item_id; reason: the words.';

-- ------------------------------------------------------------------ the answers they cover

create or replace view answer_left_out with (security_invoker = true) as
select r.id as item_result_id, r.tenant_id, c.sheet_instance_id, pa.child_id,
       q.change_id, q.assessment_key, q.label, q.why, q.words, q.staff_id, q.by, q.at
from question_left_out q
join paper_assessment pa on pa.tenant_id = q.tenant_id and pa.assessment_key = q.assessment_key
join capture c on c.sheet_instance_id = pa.sheet_instance_id
join item_result r on r.capture_id = c.id and r.rid = q.rid
join item i on i.id = r.item_id and i.template = q.template
where public.result_slot(i.item_key, r.raw_read::jsonb) = q.slot;

comment on view answer_left_out is
  'Every answer a question left out of its assessment''s marks covers (ADR 0168), on every paper of the assessment, read now or later, with who left it out, when and why. Counts of marks, the maths graph and child_skill_state leave these out; the answers themselves stay.';

-- ------------------------------------------------------------------ the graph's door leaves them out

-- Same columns as 20261205100000; one more condition.
create or replace view evidence_placed with (security_invoker = true) as
select e.id, e.tenant_id, e.child_id, e.skill_code, e.rung_code, e.correct, e.misconception_codes, e.channel,
       e.item_result_id, e.observed_at, e.stored_at, e.confirmed_by, e.created_at, e.updated_at,
       coalesce(i.rung_code, e.rung_code) as placed_rung
from evidence_event e
left join item_result r on r.id = e.item_result_id
left join item i on i.id = r.item_id
where e.kind = 'written'
  and (e.item_result_id is null
   or e.created_at = (select max(e2.created_at) from evidence_event e2 where e2.item_result_id = e.item_result_id))
  -- a question left out of its assessment's marks is no evidence of the skill (ADR 0168); put back, it is again
  and not exists (select 1 from answer_left_out x where x.item_result_id = e.item_result_id);

-- Same columns as 20270125270000; one more condition: a left-out question's answers say nothing of how hard it is.
create or replace view item_stat with (security_invoker = true) as
select r.tenant_id, r.item_id, count(*)::int as n,
       avg((r.status = 'correct')::int)::numeric(5, 4) as p_correct
from item_result r
join capture c on c.id = r.capture_id
where r.state = 'confirmed' and r.status in ('correct', 'wrong', 'blank') and c.superseded_by is null
  and not exists (select 1 from answer_left_out x where x.item_result_id = r.id)
group by r.tenant_id, r.item_id;

-- ------------------------------------------------------------------ grants

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on paper_assessment, question_left_out, answer_left_out to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on paper_assessment, question_left_out, answer_left_out to app_web;
  end if;
end $$;
