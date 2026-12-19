-- On me is one list, from the school's records (ADR 0267; Nimish, 19 Dec 2026: "a teacher should open the console the evening before and
-- see tomorrow already laid out, without anyone typing it, and get told when work she asked for is done").
--
-- * `on_me(day)`: ONE door, one round trip, rows of seven kinds for the signed-in person, each said once by the record it comes from and
--   gone when it is done there: `task` (hand-made, Done here), `lesson` (the timetable's sessions of the classes she holds),
--   `cover` (a one-day cover grant), `upload` (an assessment given out of her classes with no scan in), `notes` (parent notes of
--   her classes still to sign), `ticket` (parent tickets waiting on her) and `duty` (the rota). Each row is Late, Today or Tomorrow
--   (the next school day: the weekdays and holidays the school's own settings say); hand-made tasks with no date or due later are Later.
--   Only what she may see: the same rights and the same grants as the pages that own each kind.
-- * `duty`: the rota ("Assembly", "Gate", "Bus"): a title, a place, weekdays, a time, a person and the dates it runs. Made, changed and
--   ended by someone with the right `events`; every member of staff with Work reads it.
-- * `on_me_for`: the same rows for one person, for the engine's evening note (no signed-in person there). Engine only.
-- * Tell the asker: a task marked Done writes its chat line even when the chat was not yet open; `task_late_line` is the engine's
--   one way to write the late line. The pushes go from the engine (`task.alerted` keeps once per task per event).
--
-- ADDITIVE ONLY (task_set and task_done are replaced, keeping their words). Written to run twice.

-- ------------------------------------------------------------------ the rota

create table if not exists duty (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  title      text not null check (btrim(title) <> '' and length(title) <= 120),
  place      text check (length(place) <= 120),
  weekdays   integer[] not null check (cardinality(weekdays) > 0 and weekdays <@ array[1, 2, 3, 4, 5, 6, 7]),
  starts_at  time not null,
  ends_at    time,
  staff_id   uuid not null references staff(id),
  valid_from date not null,
  valid_to   date,
  made_by    uuid references staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  check (valid_to is null or valid_to >= valid_from)
);
create index if not exists duty_staff on duty (tenant_id, staff_id);

-- ------------------------------------------------------------------ the school's days

-- The next school day after p_day: one of the weekdays `tickets.school_hours` names (Monday to Friday while it names none) and not a day
-- every campus is shut. None within three weeks → null.
create or replace function internal.next_school_day(p_tenant uuid, p_day date) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  with wd as (
    select coalesce((select array(select jsonb_array_elements_text(c.value -> 'weekdays')::integer)
                     from config c where c.tenant_id = p_tenant and c.key = 'tickets.school_hours' and c.value ? 'weekdays'),
                    array[1, 2, 3, 4, 5]) as days
  )
  select p_day + n from generate_series(1, 21) n cross join wd
  where extract(isodow from p_day + n)::integer = any (wd.days)
    and not (exists (select from campus k where k.tenant_id = p_tenant)
             and not exists (select from campus k where k.tenant_id = p_tenant and not exists (
                   select from school_day d where d.campus_id = k.id and d.on_date = p_day + n and d.kind = 'holiday')))
  order by n limit 1
$$;

-- ------------------------------------------------------------------ the rows

-- What is on one person for today and the next school day (and later and late, for tasks), from the records. `p_rights` are the rights
-- the person holds (the pages' own: lessons and tickets are My day's, uploads and parent notes are Assessments'); `p_kinds` which kinds
-- to read. Nothing is stored: every row is worked out from its record, so a thing done at its source is gone at once.
create or replace function internal.on_me_rows(p_staff uuid, p_tenant uuid, p_today date, p_rights text[], p_kinds text[])
returns table (kind text, ref text, title text, detail text, on_date date, at_time time, urgent boolean, n integer, bucket text, extra jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tomorrow date := internal.next_school_day(p_tenant, p_today);
  v_lessons boolean := 'today' = any (p_rights) and (
      coalesce((select c.value = 'true'::jsonb from config c where c.tenant_id = p_tenant and c.key = 'educator.timetable_enabled'), false)
      or exists (select from staff_role_grant g join config c on c.tenant_id = g.tenant_id and c.key = 'educator.preview_roles'
                 where g.staff_id = p_staff and c.value ? g.role_code and g.valid_from <= p_today
                   and (g.valid_to is null or g.valid_to >= p_today)));
begin
  return query
  with days as (
    select x.d from (values (p_today), (v_tomorrow)) x (d) where x.d is not null
  ), held as (
    -- the classes she holds on each of the two days (the timetable's own rule, engine/w2_print/educator_gate.py `held`): a cover is
    -- her day's alone; a grant naming a subject holds that subject's lessons only
    select d.d, g.school_class_id as class_id, sc.label, sc.campus_id,
           bool_or(g.role_code <> 'cover_educator') as own,
           case when bool_or(g.role_code <> 'cover_educator' and g.subject_code is null) then null
                else array_agg(distinct g.subject_code) filter (where g.role_code <> 'cover_educator') end as subjects
    from days d
    join staff_role_grant g on g.tenant_id = p_tenant and g.staff_id = p_staff and g.school_class_id is not null
      and g.valid_from <= d.d and (g.valid_to is null or g.valid_to >= d.d)
    join school_class sc on sc.id = g.school_class_id
    where g.role_code = any (coalesce((select array(select jsonb_array_elements_text(c.value)) from config c
                                       where c.tenant_id = p_tenant and c.key = 'educator.timetable_roles'),
                                      array['class_teacher', 'cover_educator', 'subject_educator']))
    group by d.d, g.school_class_id, sc.label, sc.campus_id
  ), heads as (
    -- a lesson's head (math, story) and the subject codes its activity groups are spelled as (curriculum.subjects)
    select h ->> 'code' as code, h ->> 'label' as label,
           array(select coalesce(sp.v -> 'spellings' ->> g, (select s.code from subject s where s.tenant_id = p_tenant and g in (s.name, s.label, s.code) limit 1))
                 from jsonb_array_elements_text(h -> 'groups') g) as subjects
    from config c cross join lateral jsonb_array_elements(c.value) h
    left join lateral (select c2.value as v from config c2 where c2.tenant_id = p_tenant and c2.key = 'curriculum.subjects') sp on true
    where c.tenant_id = p_tenant and c.key = 'timetable.heads' and v_lessons
  ), lessons as (
    select h.d, h.class_id, h.label, h.own, s.id as session_id, p.starts_at, p.ends_at, p.label as period,
           coalesce(hd.label, nullif(s.text, ''), p.label) as what
    from held h
    join school_day sd on sd.campus_id = h.campus_id and sd.on_date = h.d and sd.kind <> 'holiday'
    join session s on s.school_class_id = h.class_id and s.school_day_id = sd.id and s.state = 'planned' and s.kind <> 'fixed'
    join period p on p.id = s.period_id and not p.fixed
    left join heads hd on hd.code = s.subject_code
    where v_lessons and ('lesson' = any (p_kinds) or 'cover' = any (p_kinds))
      and (not h.own or h.subjects is null or hd.subjects && h.subjects)
  ), mine as (
    select distinct h.label, h.subjects from held h where h.d = p_today and h.own and 'assessments' = any (p_rights)
  )
  -- hand-made tasks
  select 'task'::text, t.id::text, t.title, null::text, t.due_on, t.due_time, t.urgent, null::integer,
         case when t.due_on < p_today then 'late' when t.due_on = p_today then 'today'
              when t.due_on > p_today and t.due_on <= v_tomorrow then 'tomorrow' else 'later' end,
         jsonb_build_object('state', t.state, 'event_id', t.event_id, 'event', e.name, 'asked_by', t.asked_by,
                            'must_send', (select count(*) from jsonb_array_elements(t.docs) x where x ->> 'need' = 'must_send'))
  from task t left join school_event e on e.id = t.event_id
  where 'task' = any (p_kinds) and t.tenant_id = p_tenant and t.owner_id = p_staff and t.state <> 'done'
  union all
  -- the lessons she teaches, each opening its plan
  select 'lesson', l.session_id::text, l.what, l.label, l.d, l.starts_at, false, null::integer,
         case when l.d = p_today then 'today' else 'tomorrow' end,
         jsonb_build_object('ends_at', l.ends_at, 'period', l.period)
  from lessons l where l.own and 'lesson' = any (p_kinds)
  union all
  -- a class given to her for the day: one row a class, with its lessons counted
  select 'cover', coalesce((array_agg(l.session_id::text order by l.starts_at))[1], h.class_id::text), h.label, null::text, h.d,
         min(l.starts_at), false, count(l.session_id)::integer, case when h.d = p_today then 'today' else 'tomorrow' end,
         jsonb_build_object('class_id', h.class_id)
  from held h left join lessons l on l.class_id = h.class_id and l.d = h.d and not l.own
  where not h.own and 'cover' = any (p_kinds) and v_lessons
  group by h.d, h.class_id, h.label
  union all
  -- the rota
  select 'duty', du.id::text, du.title, du.place, d.d, du.starts_at, false, null::integer,
         case when d.d = p_today then 'today' else 'tomorrow' end, jsonb_build_object('ends_at', du.ends_at)
  from days d join duty du on du.tenant_id = p_tenant and du.staff_id = p_staff and du.valid_from <= d.d
    and (du.valid_to is null or du.valid_to >= d.d) and extract(isodow from d.d)::integer = any (du.weekdays)
  where 'duty' = any (p_kinds)
  union all
  -- assessments given out of her classes, no copy of which has a scan in
  select 'upload', x.kind || '~' || x.sec || '~' || coalesce(x.w, '') || '~' || coalesce(x.setk, ''), min(x.title), x.sec,
         null::date, null::time, false, count(*)::integer, 'today',
         jsonb_build_object('kind', x.kind, 'week', x.w, 'given', max(x.made)::date)
  from (
    select coalesce(si.kind, 'earlier') as kind, coalesce(si.section, ch.section) as sec, wk.w,
           case when coalesce(si.kind, 'earlier') in ('focus', 'custom') then null
                when t.skill_set_code is null and si.key ? 'areas' then 'areas:' || (si.key -> 'areas')::text
                else coalesce(t.skill_set_code, t.id::text) end as setk,
           coalesce(ss.name, t.key ->> 'title', t.code) as title, si.created_at as made,
           exists (select from capture k where k.sheet_instance_id = si.id and k.superseded_by is null) as scanned
    from sheet_instance si
    join sheet_template t on t.id = si.sheet_template_id
    left join child_now ch on ch.id = si.child_id
    left join skill ss on ss.tenant_id = t.tenant_id and ss.code = t.skill_set_code
    cross join lateral (select coalesce(to_char(coalesce(si.week, t.week), 'IYYY-"W"IW'), si.key ->> 'week', t.key ->> 'week') as w) wk
    join mine m on m.label = coalesce(si.section, ch.section)
      and (m.subjects is null or public.sheet_subject(si.sheet_template_id) = any (m.subjects))
    where 'upload' = any (p_kinds) and si.tenant_id = p_tenant and si.child_id is not null
      and si.print_status in ('printed', 'with_teacher') and si.created_at > p_today - 45
  ) x
  group by x.kind, x.sec, x.w, x.setk
  having not bool_or(x.scanned)
  union all
  -- parent notes of her classes written and not yet signed (the newest of each child and assessment)
  select 'notes', pn.assessment_key, null::text, c.section, null::date, null::time, false, count(*)::integer, 'today',
         jsonb_build_object('section', c.section)
  from mine m
  join child_now c on c.tenant_id = p_tenant and c.active and c.section = m.label
  cross join lateral (select distinct on (x.assessment_key) x.assessment_key, x.approved_by from parent_note x
                      where x.child_id = c.id and x.assessment_key is not null and x.created_at > now() - interval '120 days'
                      order by x.assessment_key, x.created_at desc) pn
  where 'notes' = any (p_kinds) and pn.approved_by is null
  group by pn.assessment_key, c.section;
end $$;

-- The signed-in person's list: what internal.on_me_rows says, and the parent tickets waiting on her (the tickets door keeps to her
-- classes and rights). `p_day` is today (the school's), for a test or a link; null is today.
create or replace function public.on_me(p_day date default null)
returns table (kind text, ref text, title text, detail text, on_date date, at_time time, urgent boolean, n integer, bucket text, extra jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v_rights text[] := public.my_rights();
        v_today date := coalesce(p_day, internal.school_day(public.my_tenant(), now()));
begin
  return query select * from internal.on_me_rows(v_me, v_tenant, v_today, v_rights,
                                                 array['task', 'lesson', 'cover', 'duty', 'upload', 'notes']);
  if 'today' = any (v_rights) then
    return query
    select 'ticket'::text, t.id::text, t.type_label, t.class_label, t.reply_due::date, null::time, t.level >= 4, null::integer,
           case when t.late then 'late' else 'today' end,
           jsonb_build_object('level', t.level, 'level_label', t.level_label, 'reply_due', t.reply_due)
    from public.my_tickets('open') t where t.replied_at is null;
  end if;
end $$;

-- A named person's rights on a day (my_rights' own rule, for one given person: their staff row's role and each grant in force that day).
create or replace function internal.rights_of(p_staff uuid, p_tenant uuid, p_day date) returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct x order by x), '{}')
  from role ro
  cross join lateral unnest(ro.rights) x
  where ro.tenant_id = p_tenant and (
       ro.code = (select s.role_code from staff s where s.id = p_staff and s.tenant_id = p_tenant)
    or exists (select from staff_role_grant g where g.staff_id = p_staff and g.tenant_id = p_tenant and g.role_code = ro.code
               and g.valid_from <= p_day and (g.valid_to is null or g.valid_to > p_day)))
$$;

-- The same rows for one named person, for the engine's evening note: nobody is signed in there, so the person's rights are read from their role and grants.
create or replace function public.on_me_for(p_staff uuid, p_tenant uuid, p_today date, p_kinds text[])
returns table (kind text, ref text, title text, detail text, on_date date, at_time time, urgent boolean, n integer, bucket text, extra jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select * from internal.on_me_rows(p_staff, p_tenant, p_today, internal.rights_of(p_staff, p_tenant, p_today), p_kinds)
$$;


-- ------------------------------------------------------------------ the rota's doors

create or replace function public.duties_list()
returns table (id uuid, title text, place text, weekdays integer[], starts_at time, ends_at time, staff_id uuid, person text,
               valid_from date, valid_to date, may_edit boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.id, d.title, d.place, d.weekdays, d.starts_at, d.ends_at, d.staff_id, ps.name, d.valid_from, d.valid_to,
         'events' = any (public.my_rights())
  from duty d left join pii.staff ps on ps.staff_id = d.staff_id
  where d.tenant_id = public.my_tenant() and internal.work_me() is not null
    and (d.valid_to is null or d.valid_to >= internal.school_day(d.tenant_id, now()))
  order by d.weekdays[1], d.starts_at, d.title
$$;

-- A new duty (p_id null) or a duty's words, days, time and person. Only someone who runs events.
create or replace function public.duty_save(p_id uuid, p_title text, p_place text, p_weekdays integer[], p_starts time, p_ends time,
                                            p_staff uuid, p_from date) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v uuid := p_id;
begin
  if not 'events' = any (public.my_rights()) then raise exception 'only someone who runs events can change the duty rota'; end if;
  if btrim(coalesce(p_title, '')) = '' then raise exception 'say what the duty is'; end if;
  if coalesce(cardinality(p_weekdays), 0) = 0 or not p_weekdays <@ array[1, 2, 3, 4, 5, 6, 7] then raise exception 'choose the days of the week'; end if;
  if p_starts is null then raise exception 'say when it starts'; end if;
  if p_ends is not null and p_ends <= p_starts then raise exception 'it must end after it starts'; end if;
  if p_staff is null or not exists (select from staff where id = p_staff and tenant_id = v_tenant and active) then
    raise exception 'that person is not on the staff';
  end if;
  if v is null then
    insert into duty (tenant_id, title, place, weekdays, starts_at, ends_at, staff_id, valid_from, made_by)
    values (v_tenant, btrim(p_title), nullif(btrim(coalesce(p_place, '')), ''), (select array_agg(distinct x order by x) from unnest(p_weekdays) x),
            p_starts, p_ends, p_staff, coalesce(p_from, internal.school_day(v_tenant, now())), v_me)
    returning id into v;
  else
    update duty set title = btrim(p_title), place = nullif(btrim(coalesce(p_place, '')), ''),
           weekdays = (select array_agg(distinct x order by x) from unnest(p_weekdays) x), starts_at = p_starts, ends_at = p_ends,
           staff_id = p_staff, valid_from = coalesce(p_from, valid_from), updated_at = now()
    where id = v and tenant_id = v_tenant and (valid_to is null or valid_to >= coalesce(p_from, valid_from));
    if not found then raise exception 'that duty was not found'; end if;
  end if;
  return v;
end $$;

-- A duty ends on a day (the last day it runs; today when none is given). Its row stays: the days before it were run.
create or replace function public.duty_end(p_id uuid, p_on date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_on date;
begin
  perform internal.work_need();
  if not 'events' = any (public.my_rights()) then raise exception 'only someone who runs events can change the duty rota'; end if;
  v_on := coalesce(p_on, internal.school_day(v_tenant, now()));
  update duty set valid_to = v_on, updated_at = now()
  where id = p_id and tenant_id = v_tenant and valid_from <= v_on and (valid_to is null or valid_to > v_on);
  if not found then raise exception 'that duty was not found, or it ends sooner already'; end if;
end $$;

-- ------------------------------------------------------------------ telling the asker

-- Done keeps its chat line even when the task's chat had not been opened yet (it used to be written only into an open chat), and clears
-- the "asker told" mark so a task done again after being reopened tells its asker again.
create or replace function public.task_done(p_task uuid, p_sent uuid[], p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); t task; v_missing integer; v_thread uuid;
begin
  select * into t from task where id = p_task and tenant_id = public.my_tenant() for update;
  if not found or not internal.task_open_to_me(p_task) then raise exception 'that task was not found'; end if;
  if t.owner_id is distinct from v_me and not (t.asked_by = v_me or (t.event_id is not null and internal.work_runs(t.event_id))
                                               or 'events' = any (public.my_rights())) then
    raise exception 'only the task''s owner, or who asked for it, can mark it done';
  end if;
  select count(*) into v_missing from jsonb_array_elements(t.docs) d
  where d ->> 'need' = 'must_send' and not (d ->> 'document_id')::uuid = any (coalesce(p_sent, '{}'));
  if v_missing > 0 and btrim(coalesce(p_note, '')) = '' then
    raise exception 'tick each document that must go out, or say why it did not';
  end if;
  update task set state = 'done', done_at = now(), done_by = v_me, sent_docs = coalesce(p_sent, '{}'),
         done_note = nullif(btrim(coalesce(p_note, '')), ''), alerted = alerted - 'asker_done', updated_at = now()
  where id = p_task;
  insert into chat_thread (tenant_id, kind, task_id) values (t.tenant_id, 'task', p_task) on conflict do nothing;
  select id into v_thread from chat_thread where task_id = p_task;
  perform internal.chat_line(v_thread, 'Done', p_task);
end $$;

-- A task that goes late: its chat's system line, written by the engine (nobody is signed in), once the asker is told.
create or replace function public.task_late_line(p_task uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t task; v_thread uuid;
begin
  select * into t from task where id = p_task and state <> 'done';
  if not found then return; end if;
  insert into chat_thread (tenant_id, kind, task_id) values (t.tenant_id, 'task', p_task) on conflict do nothing;
  select id into v_thread from chat_thread where task_id = p_task;
  perform internal.chat_line(v_thread, 'Late: was due ' || coalesce(to_char(t.due_on, 'DD Mon'), 'earlier'), p_task);
end $$;

-- Tasks already late or already done when this ships are not news: mark them as told, so only a task that goes late or is done from now on
-- tells its asker (the engine would otherwise write a "Late" line into every old task's chat on the first morning).
update task set alerted = alerted || jsonb_build_object('asker_late', now())
where asked_by is not null and owner_id is distinct from asked_by and owner_id is not null and state <> 'done'
  and due_on < internal.school_day(tenant_id, now()) and not alerted ? 'asker_late';
update task set alerted = alerted || jsonb_build_object('asker_done', now())
where asked_by is not null and owner_id is distinct from asked_by and state = 'done' and not alerted ? 'asker_done';

-- ------------------------------------------------------------------ the evening note's switch and words

-- `work.notes` gains the evening note: {"evening": {"on": true, "at": "18:00"}}. A school that set its own row keeps every other word.
update config set value = value || '{"evening": {"on": true, "at": "18:00"}}'::jsonb, updated_at = now()
where key = 'work.notes' and jsonb_typeof(value) = 'object' and not value ? 'evening';

-- ------------------------------------------------------------------ who may

revoke all on function internal.rights_of(uuid, uuid, date), internal.next_school_day(uuid, date), internal.on_me_rows(uuid, uuid, date, text[], text[]),
  public.on_me(date), public.on_me_for(uuid, uuid, date, text[]), public.duties_list(),
  public.duty_save(uuid, text, text, integer[], time, time, uuid, date), public.duty_end(uuid, date),
  public.task_late_line(uuid) from public;
revoke all on duty from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    revoke insert, update, delete, truncate on duty from app_web;
    grant execute on function public.on_me(date), public.duties_list(),
      public.duty_save(uuid, text, text, integer[], time, time, uuid, date), public.duty_end(uuid, date) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    -- the engine's ticker: the evening note reads each person's tomorrow and the late line is its to write
    grant select on duty to app_engine;
    grant select on task, session, school_day, period, staff_role_grant, school_class to app_engine;
    grant execute on function public.on_me_for(uuid, uuid, date, text[]), public.task_late_line(uuid) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then revoke all on duty from anon; end if;
  if exists (select from pg_roles where rolname = 'authenticated') then revoke all on duty from authenticated; end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'duty', null, null, null, 'school_wide', 'the duty rota: what, where, which weekdays, when and which member of staff (by id); no child, no family; the site writes it only through the doors')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
