-- 9 Dec 2026 (night): 1,085 of 2,014 confirmed maths answers are on LEGACY questions, made before skill sets
-- (`item.skill_set_code` null, `template` 'legacy'), so no kind link could reach them. A legacy question's kind is now
-- its rung's skill with the template 'legacy': `link-questions` tags it like any kind (one objective, maker + checker,
-- signed at G1), and both views below read that key. Undo: re-run 20270316090000's item_objective and
-- 20270320090000's evidence_objective (the views only; no table or row changes here).

create or replace view item_objective with (security_invoker = true) as
  select i.tenant_id, i.id as item_id, i.skill_set_code, i.template, i.difficulty, q.lo_code
  from item i
  left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code
    and i.skill_set_code is null and i.template = 'legacy'
  join question_objective q
    on q.tenant_id = i.tenant_id and q.skill_set_code = coalesce(i.skill_set_code, s.code) and q.template = i.template
   and q.status = 'live'
  where i.status = 'active';
comment on view item_objective is 'Each question with its objective through its kind''s live link (ADR 0195 item 3); a legacy question''s kind is its rung''s skill and ''legacy''.';

create or replace view evidence_objective with (security_invoker = true) as
select e.id as evidence_id, e.tenant_id, e.child_id, e.item_result_id, i.skill_set_code, i.template, q.lo_code,
       e.observed_at
from evidence_placed e
join item_result r on r.id = e.item_result_id
join item i on i.id = r.item_id
left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code
  and i.skill_set_code is null and i.template = 'legacy'
left join question_objective q
  on q.tenant_id = i.tenant_id and q.skill_set_code = coalesce(i.skill_set_code, s.code) and q.template = i.template
 and q.status = 'live'
where e.confirmed_by is not null;
comment on view evidence_objective is
  'Each confirmed answer with the objective its question''s kind leads to through the live link, whatever the question''s status (ADR 0197 item 3); a legacy question''s kind is its rung''s skill and ''legacy''. lo_code null: not yet linked.';
