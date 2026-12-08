-- A parent sees the child's week and progress (ADR 0192, SO-parent-console: the Timetable and Progress tabs).
--
--   * `pii.parent_week(parent, child, day)`: the child's class's lessons for the school week (Monday to Friday) holding
--     `day`, as the live timetable shows them to educators (`session`, `period`, `subject` or the head's label, the class's frame text; the
--     same reads as lib/timetable-ui.ts and engine/w2_print/k2_day.py): shown only while the school's switch
--     `educator.timetable_enabled` is on, never a holiday, never an empty slot. A fixed part of the day (Circle time,
--     Lunch) is the period's own label; a lesson its subject's label.
--   * `pii.parent_days(parent, child, from, to)`: one row per school day the child was marked (a null `from` means the start of the academic year that holds `to`; `from_day` is the start used): here, late or away, and
--     whether an absence notice of the family covered the day. The day's mark is the newest `register_mark`, else the
--     school's attendance report (`attendance`, only the class programmes the report names in
--     `attendance.program_grades`, never Daycare; late by `attendance.start_times`).
--   * `pii.parent_notes(parent, child)`: the notes about the child that the school approved and sent, newest first, as the
--     words of their lines. Nothing unsent, no scores.
--   Each first checks the child is one of the parent's own family's active children (the predicate of
--   `pii.parent_children`, without its name read and log), and returns no rows otherwise. All are security definer with a
--   fixed search_path, granted as `pii.parent_children` is, and scoped to the parent's school.
--
-- ADDITIVE ONLY: functions and one config row per school, no table. Written to run twice.

create or replace function internal.parent_has_child(p_parent uuid, p_child uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.parent p
    join public.family_child fc on fc.family_id = p.family_id and fc.child_id = p_child
    join public.child c on c.id = fc.child_id and c.active and c.tenant_id = p.tenant_id
    where p.id = p_parent)
$$;

create or replace function pii.parent_week(p_parent uuid, p_child uuid, p_day date)
returns table (on_date date, weekday integer, starts_at time, ends_at time, label text, subject text, kind text)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id from public.parent p where p.id = p_parent and internal.parent_has_child(p_parent, p_child)
  ), klass as (
    -- the class is the child's on each school day (an enrolment covering that day), so a child who joins mid-week has the days from the join
    select k.id, k.campus_id, k.tenant_id, d.id as day_id, d.on_date
    from me join public.enrolment e on e.child_id = p_child and e.tenant_id = me.tenant_id
    join public.school_class k on k.id = e.class_id and k.tenant_id = me.tenant_id
    join public.school_day d on d.campus_id = k.campus_id and d.tenant_id = k.tenant_id and d.kind <> 'holiday'
      and d.on_date between date_trunc('week', p_day)::date and date_trunc('week', p_day)::date + 4
      and d.on_date >= e.from_date and (e.to_date is null or e.to_date >= d.on_date)
  )
  select d.on_date, extract(isodow from d.on_date)::int, p.starts_at,
         coalesce(p.ends_at, (select min(q.starts_at) from public.period q
                              where q.tenant_id = p.tenant_id and q.grade_code = p.grade_code and q.starts_at > p.starts_at)),
         case when p.fixed or s.kind = 'fixed' then p.label
              else coalesce(su.label, su.name, (select h ->> 'label' from jsonb_array_elements(coalesce(heads.v, '[]')) h
                                                where h ->> 'code' = s.subject_code limit 1), nullif(fr.text, ''), p.label) end,
         s.subject_code, s.kind
  from klass
  join public.school_day d on d.id = klass.day_id
  join public.session s on s.school_class_id = klass.id and s.school_day_id = d.id and s.tenant_id = klass.tenant_id
  join public.period p on p.id = s.period_id
  left join public.subject su on su.tenant_id = s.tenant_id and su.code = s.subject_code
  left join lateral (select c.value as v from public.config c where c.tenant_id = s.tenant_id and c.key = 'timetable.heads') heads on true
  left join lateral (
    select r.text from public.timetable_rule r
    where r.kind = 'frame' and r.school_class_id = klass.id and r.cell = s.kind
      and r.subject_code is not distinct from s.subject_code
      and r.valid_from <= d.on_date and (r.valid_to is null or r.valid_to >= d.on_date)
    order by (r.period_id = p.id and r.weekday = extract(isodow from d.on_date)) desc, r.week_code, r.weekday, r.period_id
    limit 1) fr on true
  where coalesce((select c.value = 'true'::jsonb from public.config c
                  where c.tenant_id = klass.tenant_id and c.key = 'educator.timetable_enabled'), false)
  order by d.on_date, p.starts_at
$$;

drop function if exists pii.parent_days(uuid, uuid, date, date);
create or replace function pii.parent_days(p_parent uuid, p_child uuid, p_from date, p_to date)
returns table (on_date date, mark text, told boolean, from_day date)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id,
           coalesce(p_from, (select y.starts_on from public.academic_year y
                             where y.tenant_id = p.tenant_id and p_to between y.starts_on and y.ends_on
                             order by y.starts_on desc limit 1), p_to - 365) as from_day
    from public.parent p
    where p.id = p_parent and internal.parent_has_child(p_parent, p_child)
      and (p_from is null or p_to - p_from between 0 and 400)
  ), marked as (
    select distinct on (m.on_date) m.on_date, m.mark
    from me join public.register_mark m on m.tenant_id = me.tenant_id and m.child_id = p_child
      and m.on_date between me.from_day and p_to
    order by m.on_date, m.created_at desc, m.id desc
  ), starts as (
    select c.value as v from me join public.config c on c.tenant_id = me.tenant_id and c.key = 'attendance.start_times'
  ), programs as (
    select c.value as v from me join public.config c on c.tenant_id = me.tenant_id and c.key = 'attendance.program_grades'
  ), reported as (
    select a.on_date, case when a.status <> 'present' then 'away'
                           when a.in_time > nullif((select s.v ->> a.program from starts s), '')::time then 'late'
                           else 'here' end as mark
    from me join public.attendance a on a.tenant_id = me.tenant_id and a.child_id = p_child
      and a.on_date between me.from_day and p_to
    where exists (select 1 from programs g where g.v ? a.program)
      and not exists (select 1 from marked m where m.on_date = a.on_date)
  ), day_marks as (
    select * from marked union all select * from reported
  )
  select x.on_date, x.mark, exists (
           select 1 from me join pii.parent_request r on r.family_id = me.family_id and r.child_id = p_child
           where r.kind = 'absence' and r.absent_from <= x.on_date and r.absent_to >= x.on_date),
         (select me.from_day from me)
  from day_marks x
  order by x.on_date
$$;

create or replace function pii.parent_notes(p_parent uuid, p_child uuid)
returns table (week date, sent_at timestamptz, words text[])
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select n.week, n.sent_at, array(select l.v ->> 'words' from jsonb_array_elements(n.lines) with ordinality as l(v, i) order by l.i)
  from public.parent p
  join public.parent_note n on n.tenant_id = p.tenant_id and n.child_id = p_child
  where p.id = p_parent and internal.parent_has_child(p_parent, p_child)
    and n.sent_at is not null and jsonb_array_length(n.lines) > 0
  order by n.week desc, n.sent_at desc
$$;

-- The share of days the school hopes a child is in (the Progress bar turns amber below it): a row of the school's own, 0.9 to start, for every school that has none.
insert into public.config (tenant_id, key, value, description)
select t.id, 'attendance.hoped_share', '0.9'::jsonb,
       'The share of days a child is in (here or late) that the school hopes for, from 0 to 1. The parent Progress bar is green at or above it and amber below, never red (ADR 0192).'
from public.tenant t
on conflict (tenant_id, key) do nothing;

revoke all on function internal.parent_has_child(uuid, uuid), pii.parent_week(uuid, uuid, date),
  pii.parent_days(uuid, uuid, date, date), pii.parent_notes(uuid, uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_week(uuid, uuid, date), pii.parent_days(uuid, uuid, date, date),
      pii.parent_notes(uuid, uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.parent_week(uuid, uuid, date), pii.parent_days(uuid, uuid, date, date),
      pii.parent_notes(uuid, uuid) to app_engine;
  end if;
end $$;
