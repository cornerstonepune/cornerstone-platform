-- One home for each figure (ADR 0330). A figure that several pages show is worked out in one view or function here, and every page
-- and the engine read that. Nothing is stored: each view reads the rows as they are, under the reader's own rules (security invoker).
-- docs/figures.md is the map; tests/test_figures.py fails when code reads the raw rows again.

-- 1. A child's school day: one mark a day. The register's newest mark when there is one, else the school's attendance report for the
--    class programme. A care programme (config `attendance.care_programs`) is not a school day.
create or replace view public.child_day with (security_invoker = true) as
with reg as (
  select distinct on (m.tenant_id, m.child_id, m.on_date) m.tenant_id, m.child_id, m.on_date, m.mark
  from public.register_mark m
  order by m.tenant_id, m.child_id, m.on_date, m.created_at desc, m.id desc
), rep as (
  select distinct on (a.tenant_id, a.child_id, a.on_date) a.tenant_id, a.child_id, a.on_date, a.status, a.in_time, a.program,
         a.in_time > nullif(btrim(starts.value ->> a.program), '')::time as late
  from public.attendance a
  left join public.config care on care.tenant_id = a.tenant_id and care.key = 'attendance.care_programs'
  left join public.config starts on starts.tenant_id = a.tenant_id and starts.key = 'attendance.start_times'
  where not coalesce(care.value ? a.program, false)
  order by a.tenant_id, a.child_id, a.on_date, (a.status = 'present') desc, a.updated_at desc
)
select reg.tenant_id, reg.child_id, reg.on_date,
       case when reg.mark = 'away' then 'absent' else 'present' end as mark,
       case when reg.mark = 'away' then null else reg.mark = 'late' end as late,
       'register'::text as source, null::text as program, null::time as in_time
from reg
union all
select rep.tenant_id, rep.child_id, rep.on_date, rep.status, case when rep.status = 'present' then rep.late end, 'report', rep.program, rep.in_time
from rep
where not exists (select 1 from public.register_mark m
                  where m.tenant_id = rep.tenant_id and m.child_id = rep.child_id and m.on_date = rep.on_date);
comment on view public.child_day is
  'A child''s school day, one mark a day (present, absent, leave): the newest register mark, else the attendance report''s class row; care programmes left out. The one home of every attendance figure (ADR 0330).';

-- 2. The share of days present: present out of the days marked (here, away, on leave), to one decimal.
create or replace function public.attendance_pct(p_present bigint, p_marked bigint) returns numeric
language sql immutable parallel safe set search_path to 'public'
as $$ select round(100.0 * p_present / nullif(p_marked, 0), 1) $$;

-- 3. A child's attendance over a school year, so far.
create or replace view public.child_attendance with (security_invoker = true) as
select d.tenant_id, d.child_id, y.id as academic_year_id, y.starts_on, y.ends_on,
       count(*) filter (where d.mark = 'present')::int as present,
       count(*) filter (where d.mark = 'absent')::int as absent,
       count(*) filter (where d.mark = 'leave')::int as leave,
       count(*) filter (where d.late)::int as late,
       public.attendance_pct(count(*) filter (where d.mark = 'present'), count(*)) as pct
from public.child_day d
join public.academic_year y on y.tenant_id = d.tenant_id and d.on_date between y.starts_on and y.ends_on
group by d.tenant_id, d.child_id, y.id, y.starts_on, y.ends_on;
comment on view public.child_attendance is
  'A child''s days present, absent and on leave in a school year, and the share present (ADR 0330).';

-- 4. Whether the school is open on a day: a teaching or changed-timing day on the campus's calendar (the school's, where the campus has
--    none of its own). A day the calendar leaves out while later days are on it is closed (the vacation). Past the calendar's end:
--    Monday to Friday (ADR 0271).
create or replace function public.school_open_on(p_tenant uuid, p_on date, p_campus uuid default null) returns boolean
language sql stable set search_path to 'public'
as $$
  with cal as (
    select d.on_date, d.kind from school_day d
    where d.tenant_id = p_tenant and d.on_date >= p_on
      and (p_campus is null or d.campus_id = p_campus
           or not exists (select 1 from school_day o where o.tenant_id = p_tenant and o.campus_id = p_campus))
  )
  select case
    when exists (select 1 from cal where on_date = p_on and kind in ('teaching', 'changed_timing')) then true
    when exists (select 1 from cal) then false
    else extract(isodow from p_on) between 1 and 5
  end
$$;

-- 5. A skill a child has checked answers on: one skill set, standing at the weakest of the skills it tests, so a skill set of two
--    lanes is one skill. The numbers beside it are the weakest lane's, the ones its state was read from.
create or replace view public.child_set_state with (security_invoker = true) as
select w.tenant_id, w.child_id, w.set_code, w.rung_code, w.set_name, w.grade, w.topic_code, w.skill_code, w.state,
       w.colour, w.severity, w.state_ord, w.enough, w.needs_work, w.n_events, w.n_correct, w.repeating_misconception, w.last_seen,
       public.skill_taught_in(w.tenant_id, w.set_code, (select c.section from public.child_now c where c.id = w.child_id)) as taught
from (
  select distinct on (s.tenant_id, s.child_id, k.code)
         s.tenant_id, s.child_id, k.code as set_code, k.rung_code, k.name as set_name, k.grade, k.topic_code, s.skill_code, s.state,
         cs.colour, cs.severity, cs.ord as state_ord, cs.enough, cs.needs_work, s.n_events, s.n_correct, s.repeating_misconception, s.last_seen
  from public.child_skill_state s
  join public.skill k on k.tenant_id = s.tenant_id and k.rung_code = s.rung_code and s.skill_code = any(k.registry_codes)
  join public.child_state cs on cs.tenant_id = s.tenant_id and cs.code = s.state
  where s.kind = 'written' and s.n_events > 0
  order by s.tenant_id, s.child_id, k.code, cs.severity, cs.ord, s.n_correct::numeric / s.n_events, s.skill_code
) w;
comment on view public.child_set_state is
  'Where a child stands on a skill (one skill set, at its weakest lane), from checked answers. The one home of every count of a child''s skills (ADR 0330).';

-- 6. A taught objective: academic, not retired, and not a heading the school keeps for events (config `curriculum.units` not_units).
create or replace view public.taught_objective with (security_invoker = true) as
select lo.id, lo.tenant_id, lo.code, lo.band, lo.subject_code, lo.unit, lo.unit_code, lo.unit_ord, lo.title, lo.ord, lo.source, lo.source_text, lo.topic_code, lo.created_at
from public.learning_objective lo
where not lo.retired and lo.kind = 'academic'
  and not exists (select 1 from public.config c
                  where c.tenant_id = lo.tenant_id and c.key = 'curriculum.units' and c.value -> 'not_units' ? lo.unit);
comment on view public.taught_objective is
  'The learning objectives the school teaches: academic, not retired, not an event. The one home of every count of objectives (ADR 0330).';

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'app_engine') then
    grant select on public.child_day, public.child_attendance, public.child_set_state, public.taught_objective to app_engine;
    grant execute on function public.attendance_pct(bigint, bigint), public.school_open_on(uuid, date, uuid) to app_engine;
  end if;
  if exists (select 1 from pg_roles where rolname = 'app_web') then
    grant select on public.child_day, public.child_attendance, public.child_set_state, public.taught_objective to app_web;
    grant execute on function public.attendance_pct(bigint, bigint), public.school_open_on(uuid, date, uuid) to app_web;
  end if;
end $$;
revoke all on function public.attendance_pct(bigint, bigint), public.school_open_on(uuid, date, uuid) from public;

-- 7. What a parent reads of their child's days: the same days, in the parent's words.
create or replace function pii.parent_days(p_parent uuid, p_child uuid, p_from date, p_to date)
 returns table(on_date date, mark text, told boolean, from_day date)
 language sql stable security definer set search_path to 'pii', 'public', 'pg_temp'
as $function$
  with me as (
    select p.tenant_id, p.family_id,
           coalesce(p_from, (select y.starts_on from public.academic_year y
                             where y.tenant_id = p.tenant_id and p_to between y.starts_on and y.ends_on
                             order by y.starts_on desc limit 1), p_to - 365) as from_day
    from public.parent p
    where p.id = p_parent and internal.parent_has_child(p_parent, p_child)
      and (p_from is null or p_to - p_from between 0 and 400)
  )
  select d.on_date, case when d.mark <> 'present' then 'away' when d.late then 'late' else 'here' end, exists (
           select 1 from pii.parent_request r where r.family_id = me.family_id and r.child_id = p_child
             and r.kind = 'absence' and r.absent_from <= d.on_date and r.absent_to >= d.on_date),
         me.from_day
  from me join public.child_day d on d.tenant_id = me.tenant_id and d.child_id = p_child and d.on_date between me.from_day and p_to
  order by d.on_date
$function$;
