-- ADR 0217 item 1, step 1: a child's grade is this school year's `year_programme.grade_code` (ADR 0194 item 3).
-- Nothing reads `child.band` after this migration; a later one drops it. Equal on live for every child on 11 Dec 2026
-- (143 graded and daycare-only children; the 10 daycare-only have no grade in either home), checked below too.

-- 1. Each child's programme in the school year of the school's today (the year turns on its own on 1 April).
--    `year_programme` stays the office's record (ADR 0143 item 7: an educator reads none of it and corrects none).
--    `child_grade` hands out the grade to whoever may read the child, as `child.band` was read:
--    - the rows the reader may read in `year_programme` itself (the engine, the office, the founders: every child);
--    - plus `my_child_grades()`: the grade alone, for each child `child`'s own website rule lets the signed-in person
--      read (an educator: her own classes' children). It runs as its owner and repeats that rule; signed out, nothing.
--    Every view applies the reader's rules (`security_invoker`); the function is the one door past them.
create function public.my_child_grades()
returns table (child_id uuid, tenant_id uuid, academic_year_id uuid, grade_code text, campus_id uuid, daycare boolean)
language sql stable security definer set search_path = public, pg_temp as $f$
  select yp.child_id, yp.tenant_id, yp.academic_year_id, yp.grade_code, yp.campus_id, yp.daycare
  from academic_year y
  join year_programme yp on yp.academic_year_id = y.id
  where yp.tenant_id = (select public.my_tenant())
    and internal.school_day(y.tenant_id, now()) between y.starts_on and y.ends_on
    and ((select public.my_reach('children') = 'all')
         or ((select public.my_reach('children') = 'own')
             and yp.child_id = any ((select public.my_ids('children', 'child'))::uuid[])))
$f$;
revoke all on function public.my_child_grades() from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on function public.my_child_grades() from anon, authenticated;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.my_child_grades() to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function public.my_child_grades() to app_engine;
  end if;
end $$;

create view child_grade with (security_invoker = true) as
select yp.child_id, yp.tenant_id, yp.academic_year_id, yp.grade_code, yp.campus_id, yp.daycare
from academic_year y
join year_programme yp on yp.academic_year_id = y.id
-- the school's today as `internal.school_day` says it, written out: the website's role may not call `internal` functions
where (now() at time zone (select c.value #>> '{}' from config c where c.tenant_id = y.tenant_id
                           and c.key = 'school.time_zone'))::date between y.starts_on and y.ends_on
union
select * from public.my_child_grades();

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then grant select on child_grade to app_web; end if;
  if exists (select from pg_roles where rolname = 'app_engine') then grant select on child_grade to app_engine; end if;
end $$;

-- the two homes agree before one stops being read (a child with a programme this year and a band that differs)
do $$
declare n integer;
begin
  select count(*) into n from child c join child_grade g on g.child_id = c.id
  where c.band is distinct from g.grade_code;
  if n > 0 then
    raise exception 'ADR 0217: % children''s band differs from this year''s programme; tidy them first (engine family tidy)', n;
  end if;
end $$;

-- 2. `child_now.band` is the programme's grade: the same columns, so every page reading `child_now` is unchanged.
create or replace view child_now with (security_invoker = true) as
select c.id, c.tenant_id, g.grade_code as band, c.active, c.created_at, c.updated_at, e.class_id, sc.label as section,
       e.roll_no
from enrolment e
join child c on c.id = e.child_id
join school_class sc on sc.id = e.class_id
left join child_grade g on g.child_id = c.id
where e.to_date is null
union all
select c.id, c.tenant_id, g.grade_code, c.active, c.created_at, c.updated_at, e.class_id, sc.label as section, e.roll_no
from enrolment e
join child c on c.id = e.child_id
join school_class sc on sc.id = e.class_id
left join child_grade g on g.child_id = c.id
where e.to_date is not null
  and not exists (select from enrolment o where o.child_id = e.child_id
                  and (o.to_date is null or (o.to_date, o.from_date, o.id) > (e.to_date, e.from_date, e.id)))
union all
select c.id, c.tenant_id, g.grade_code, c.active, c.created_at, c.updated_at, null::uuid, null::text, null::text
from child c
left join child_grade g on g.child_id = c.id
where not exists (select from enrolment o where o.child_id = c.id);

-- 3. The five functions that read `child.band` read `child_now` (one row a child, its `band` the programme's).
do $$
declare
  f record;
  src text;
  out text;
begin
  for f in select * from (values
      ('graph_level_window(uuid,boolean)', 'from child c join grade g', 'from child_now c join grade g'),
      ('graph_state_changes(uuid)', 'join child c on c.id = g.child_id', 'join child_now c on c.id = g.child_id'),
      ('pii.parent_notices(uuid)', 'join public.child c on c.id = fc.child_id', 'join public.child_now c on c.id = fc.child_id'),
      ('notice_families(text[])', 'join child c on c.id = fc.child_id', 'join child_now c on c.id = fc.child_id'),
      ('pii.parent_care_status(uuid,date)', 'join public.child ch on ch.id = fc.child_id', 'join public.child_now ch on ch.id = fc.child_id')
    ) as v (fn, was, now_) loop
    src := pg_get_functiondef(f.fn::regprocedure);
    if position(f.was in src) = 0 then
      raise exception 'ADR 0217: % no longer reads "%"', f.fn, f.was;
    end if;
    out := replace(src, f.was, f.now_);
    execute out;
  end loop;
end $$;

-- 4. `move_child` changes the grade in this year's programme (as the office's change, with the reason), never `band`.
do $$
declare
  src text := pg_get_functiondef('move_child(uuid,text,text,text,text,text,timestamptz)'::regprocedure);
  was text := 'update child set band = p_band where id = c.id and band is distinct from p_band;';
begin
  if position(was in src) = 0 then
    raise exception 'ADR 0217: move_child no longer writes band as expected';
  end if;
  src := replace(src, was,
    'if p_band is distinct from c.band then
      update year_programme yp set grade_code = p_band, set_by = ''office'', recorded_by = btrim(p_by),
             note = coalesce(nullif(btrim(coalesce(p_reason, '''')), ''''), ''grade changed on the child''''s page'')
       where yp.child_id = c.id and yp.academic_year_id = (select g.academic_year_id from child_grade g where g.child_id = c.id);
      if not found then
        return jsonb_build_object(''moved'', false, ''refused'', ''no_programme'');
      end if;
    end if;');
  execute src;
end $$;

-- every reader moved: no function or view names child.band any more (the column itself goes in a later migration)
do $$
declare bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'internal', 'pii')
    and (p.prosrc ~* 'join (public\.)?child (c|ch) on[^\n]*\n?[^\n]*\m(c|ch)\.band' or p.prosrc ~* 'update child set band');
  if bad is not null then raise exception 'ADR 0217: still reads child.band: %', bad; end if;
  if exists (select from pg_depend d join pg_rewrite r on r.oid = d.objid join pg_attribute a
             on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
             where d.refobjid = 'public.child'::regclass and a.attname = 'band' and r.ev_class <> 'public.child'::regclass) then
    raise exception 'ADR 0217: a view still reads child.band';
  end if;
end $$;
