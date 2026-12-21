-- Two feedback loops (ADR 0274; Nimish, 21 Dec 2026: "for every activity that an educator does ... log some kind of an
-- observation through a voice note or efficacy of that activity ... because we are also having a curriculum team which
-- designs these lesson plans"; and "we had sports day event this time ... when we start with the sports event next year,
-- the system itself generates the list of learnings that we recorded so that we don't make those mistakes again").
--
-- * `lesson_feedback`: how one lesson went, in the words of who taught it: went well, mixed or didn't work, and a few
--   words (typed, or spoken and turned into words on the phone; no recording is kept). One per person per lesson (a
--   session): saying again changes it. It names the lesson plan it is about as it stood that day: the activity
--   (`activity_code`) and the written maths lesson (`lesson_id`), so the curriculum team reads it beside the plan.
-- * `event_learning`: one line of an event's debrief: what worked, what broke or what to change. Anyone who sees the
--   event adds lines; the writer or who runs the event takes one away. When the same event comes round again (made from
--   it, from the same playbook, or with the same name but the year), its page opens with these lines.
--
-- Rights: `today` (an educator's lessons) to say how a lesson went; `curriculum` to read every lesson's feedback; `work`
-- for events (as ADR 0260). The website reads the tables (CP-27) and writes them only through the doors below.
--
-- ADDITIVE ONLY. Written to run twice.

create table if not exists lesson_feedback (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenant(id) on delete cascade,
  session_id    uuid not null references session(id),
  class_id      uuid not null references school_class(id),
  on_day        date not null,
  activity_code text,
  lesson_id     uuid references lesson(id),
  staff_id      uuid not null references staff(id),
  went          text not null check (went in ('well', 'mixed', 'not')),
  words         text check (words is null or (btrim(words) <> '' and length(words) <= 1000)),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (session_id, staff_id)
);
create index if not exists lesson_feedback_activity on lesson_feedback (tenant_id, activity_code) where activity_code is not null;
create index if not exists lesson_feedback_lesson on lesson_feedback (lesson_id) where lesson_id is not null;
create index if not exists lesson_feedback_day on lesson_feedback (tenant_id, on_day);

create table if not exists event_learning (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  event_id    uuid not null references school_event(id) on delete cascade,
  kind        text not null check (kind in ('worked', 'broke', 'change')),
  words       text not null check (btrim(words) <> '' and length(words) <= 1000),
  by_staff    uuid not null references staff(id),
  removed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists event_learning_event on event_learning (event_id) where removed_at is null;

-- ------------------------------------------------------------------ how a lesson went

-- Say how a lesson went (or change what one said). Who may: someone with `today` who taught that class that day (its
-- class teacher or subject educator, or who led the lesson), or a coordinator, head, founder or owner. Not before the
-- lesson's day. `p_went`: well, mixed or not.
create or replace function public.lesson_feedback_save(p_session uuid, p_went text, p_words text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid; v_tenant uuid; s record;
  v_words text := nullif(btrim(coalesce(p_words, '')), '');
begin
  select me.staff_id, me.tenant_id into v_me, v_tenant from internal.resolve_staff() me;
  if v_me is null or not 'today' = any (public.my_rights()) then raise exception 'only an educator can say how a lesson went'; end if;
  if p_went is null or p_went not in ('well', 'mixed', 'not') then raise exception 'choose how it went'; end if;
  if v_words is not null and length(v_words) > 1000 then raise exception 'keep it under 1,000 letters'; end if;
  select x.id, x.school_class_id, x.led_by_staff_id, x.activity_code, d.on_date, pe.activity_id
    into s
  from session x join school_day d on d.id = x.school_day_id left join plan_entry pe on pe.id = x.plan_entry_id
  where x.id = p_session and x.tenant_id = v_tenant;
  if not found then raise exception 'that lesson was not found'; end if;
  if s.on_date > internal.school_day(v_tenant, now()) then raise exception 'a lesson is said after it is taught'; end if;
  if not (s.led_by_staff_id = v_me
          or exists (select from staff_role_grant g where g.staff_id = v_me and g.school_class_id = s.school_class_id
                     and g.valid_from <= s.on_date and (g.valid_to is null or g.valid_to > s.on_date))
          or internal.my_roles() && array['coordinator', 'head', 'founder', 'owner']) then
    raise exception 'only who taught this class can say how the lesson went';
  end if;
  insert into lesson_feedback (tenant_id, session_id, class_id, on_day, activity_code, lesson_id, staff_id, went, words)
  values (v_tenant, p_session, s.school_class_id, s.on_date,
          coalesce(s.activity_code, (select a.code from activity a where a.id = s.activity_id)),
          (select l.id from lesson l where l.session_id = p_session and l.tenant_id = v_tenant order by l.ord limit 1),
          v_me, p_went, v_words)
  on conflict (session_id, staff_id) do update set went = excluded.went, words = excluded.words, updated_at = now();
end $$;

-- ------------------------------------------------------------------ an event's learnings

create or replace function public.event_learning_add(p_event uuid, p_kind text, p_words text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v uuid; v_words text := btrim(coalesce(p_words, ''));
begin
  if not internal.event_open_to_me(p_event) then raise exception 'that event was not found'; end if;
  if p_kind is null or p_kind not in ('worked', 'broke', 'change') then raise exception 'choose what kind of learning it is'; end if;
  if v_words = '' then raise exception 'write the learning first'; end if;
  if length(v_words) > 1000 then raise exception 'keep it under 1,000 letters'; end if;
  insert into event_learning (tenant_id, event_id, kind, words, by_staff)
  values (public.my_tenant(), p_event, p_kind, v_words, v_me) returning id into v;
  return v;
end $$;

create or replace function public.event_learning_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); r record;
begin
  select * into r from event_learning where id = p_id and tenant_id = public.my_tenant() and removed_at is null;
  if not found then raise exception 'that learning was not found'; end if;
  if r.by_staff <> v_me and not internal.work_runs(r.event_id) then raise exception 'only who wrote it or who runs the event can take it away'; end if;
  update event_learning set removed_at = now(), updated_at = now() where id = p_id;
end $$;

-- The same event, before this one: made from it (along the chain), from the same playbook, or with the same name once
-- its numbers (the year) are left out. The newest first.
create or replace function public.event_before(p_event uuid)
returns table (id uuid, name text, on_date date)
language sql stable security definer set search_path = public, pg_temp as $$
  with recursive me as (
    select e.* from school_event e where e.id = p_event and e.tenant_id = public.my_tenant() and internal.event_open_to_me(e.id)
  ), chain as (
    select e.id, e.from_event_id from school_event e join me on e.id = me.from_event_id
    union
    select e.id, e.from_event_id from school_event e join chain c on e.id = c.from_event_id
  )
  select e.id, e.name, e.on_date
  from school_event e, me
  where e.tenant_id = me.tenant_id and e.id <> me.id and e.on_date < me.on_date and e.state <> 'cancelled'
    and (e.id in (select chain.id from chain)
         or (me.playbook_id is not null and e.playbook_id = me.playbook_id)
         or btrim(regexp_replace(lower(e.name), '[0-9]+', '', 'g')) = btrim(regexp_replace(lower(me.name), '[0-9]+', '', 'g')))
  order by e.on_date desc
$$;

-- ------------------------------------------------------------------ grants and access

revoke all on function public.lesson_feedback_save(uuid, text, text), public.event_learning_add(uuid, text, text),
  public.event_learning_remove(uuid), public.event_before(uuid) from public;
revoke all on lesson_feedback, event_learning from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    revoke insert, update, delete, truncate on lesson_feedback, event_learning from app_web;
    grant select on lesson_feedback, event_learning to app_web;
    grant execute on function public.lesson_feedback_save(uuid, text, text), public.event_learning_add(uuid, text, text),
      public.event_learning_remove(uuid), public.event_before(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on lesson_feedback, event_learning from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on lesson_feedback, event_learning from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'lesson_feedback', null, null, null, 'school_wide', 'how a lesson went, in the words of who taught it, for the curriculum team; staff by id, no child, no family'),
  ('public', 'event_learning', null, null, null, 'school_wide', 'a line of an event''s debrief (worked, broke, change); staff by id, no child, no family')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
