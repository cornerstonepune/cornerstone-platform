-- ADR 0190 item 3a: the attendance report's names are matched to children inside the database. The engine's role may not
-- read `pii.child` (ADR of 21 Oct 2026, each service its own role); the CP-42 loader did, so it worked only as the
-- owner. `pii.match_report_names` takes the report's distinct names (each with the grade its program is, or null) and
-- answers, per name, the children it can be: by full name (spaces, punctuation and case ignored), else, when a grade is
-- given, a child of that grade whose stored name is the start of the report's (a first name; the report adds a surname).
-- No name leaves pii: the answer is numbers and child ids. Each child matched is logged in access_log
-- ('attendance_match'). More than one child for a name is answered as is: the engine never picks.
--
-- ADDITIVE: one helper and one door. No table. Written to run twice.

create or replace function internal.name_key(p text)
returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select lower(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[^[:alnum:]_[:space:]]', ' ', 'g'), '\s+', ' ', 'g')))
$$;

create or replace function pii.match_report_names(p_tenant uuid, p_names jsonb, p_actor text)
returns table (n integer, child_id uuid, by_grade boolean)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'names are matched in a person''s name';
  end if;
  return query
  with q as (
    select (e->>'n')::integer as n, internal.name_key(e->>'name') as k, nullif(btrim(coalesce(e->>'grade', '')), '') as g
    from jsonb_array_elements(coalesce(p_names, '[]'::jsonb)) e
  ), kids as (
    select p.child_id, internal.name_key(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) as k,
      (select k2.grade_code from public.enrolment e join public.school_class k2 on k2.id = e.class_id
        where e.child_id = p.child_id and e.to_date is null limit 1) as g
    from pii.child p join public.child c on c.id = p.child_id
    where c.tenant_id = p_tenant
  ), whole as (
    select q.n, kids.child_id, false as by_grade from q join kids on kids.k = q.k and q.k <> ''
  ), part as (
    select q.n, kids.child_id, true as by_grade from q join kids on q.g is not null and kids.g = q.g and kids.k <> ''
      and (q.k = kids.k or starts_with(q.k, kids.k || ' '))
    where not exists (select 1 from whole w where w.n = q.n)
  ), found as (
    select * from whole union all select * from part
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select distinct p_tenant, p_actor, f.child_id, 'attendance_match' from found f
  )
  select f.n, f.child_id, f.by_grade from found f order by f.n, f.child_id;
end $$;
revoke execute on function pii.match_report_names(uuid, jsonb, text) from public;
do $$
begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.match_report_names(uuid, jsonb, text) to app_engine;
  end if;
end $$;
