-- ADR 0134: `sheet_subject` gives the same answer, reading a paper's questions once. The old body looked its questions up
-- inside the skills' own condition, so Postgres read all of them again for every skill (155 on live: 13,866 pages for one
-- paper of 24 questions). `staff_sees_sheet` asks it of every paper of an educator with subjects on their staff entry.
-- Same rule, same signature, same volatility and search path, so grants and callers are untouched. No table changes.
create or replace function public.sheet_subject(p_template uuid) returns text
language sql stable set search_path = public as $$
  select min(tp.subject_code)
  from sheet_template t
  cross join lateral (select array_agg(distinct i.skill_set_code) as codes from item i where i.id = any(t.item_ids)) x
  join skill s on s.tenant_id = t.tenant_id and (s.code = t.skill_set_code or s.code = any(x.codes))
  join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code
  where t.id = p_template
$$;
