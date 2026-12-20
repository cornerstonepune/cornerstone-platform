-- ADR 0262: staff leave WhatsApp only if the console reaches their phone as reliably. Nimish, 19 Dec 2026.
-- Five small things, all doors over what ADR 0237 (phone alerts) and ADR 0260 (Work, staff numbers) already keep:
--   1. a device that was sent a test alert and whose owner said "It arrived" is stamped (`staff_push.alert_ok_at`);
--   2. Setup › Staff shows, for each active person, whether a number is saved and confirmed, how many phones take alerts and
--      whether one was proved by a test (`staff_reach`);
--   3. a sheet of names and numbers is matched to staff without saving anything (`staff_numbers_plan`); the site then saves the
--      clean lines one by one through `staff_phone_set`;
--   4. the menu's Work count and the app icon's badge (`work_badge`, one cheap indexed read; `work_badge_of` for the engine,
--      which puts the same number in each Work push).

alter table staff_push add column if not exists alert_ok_at timestamptz;
-- when a test alert was last sent to this device: "It arrived" counts only just after one (push_confirm)
alter table staff_push add column if not exists test_sent_at timestamptz;

-- ADR 0237's door, unchanged but for one thing: a device that changes hands is no longer proved (its new owner has not seen a test).
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record;
begin
  select staff_id, tenant_id into me from internal.resolve_staff();
  if me.staff_id is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into staff_push (tenant_id, staff_id, endpoint, p256dh, auth)
  values (me.tenant_id, me.staff_id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set tenant_id = excluded.tenant_id,
    alert_ok_at = case when staff_push.staff_id = excluded.staff_id then staff_push.alert_ok_at end,
    staff_id = excluded.staff_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- This device, as the school knows it: no row when the school has no such device for the signed-in person; else when it was proved.
create or replace function public.push_device(p_endpoint text) returns table (alert_ok_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.alert_ok_at from staff_push p
  where p.endpoint = p_endpoint and p.staff_id = (select staff_id from internal.resolve_staff())
$$;

-- "It arrived": the signed-in person's own device is proved, if a test alert was sent to it in the last 10 minutes. → whether it was.
create or replace function public.push_confirm(p_endpoint text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  update staff_push set alert_ok_at = now(), updated_at = now()
  where endpoint = p_endpoint and staff_id = (select staff_id from internal.resolve_staff())
    and test_sent_at > now() - interval '10 minutes';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- The engine's: a test alert has just gone to this person's phones, so "It arrived" may now prove them. The site never calls it.
create or replace function public.push_test_sent(p_tenant uuid, p_staff uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update staff_push set test_sent_at = now() where tenant_id = p_tenant and staff_id = p_staff;
$$;

-- ------------------------------------------------------------------ the Reach column on Staff

-- One row per active member of staff, for whoever runs Staff (the right `families`): ids and yes/no only, no number, no address.
create or replace function public.staff_reach()
returns table (staff_id uuid, phone_saved boolean, phone_ok boolean, devices integer, confirmed boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, ps.phone is not null, ps.phone_ok_at is not null,
         (select count(*)::integer from staff_push p where p.staff_id = s.id),
         exists (select from staff_push p where p.staff_id = s.id and p.alert_ok_at is not null)
  from staff s
  left join pii.staff ps on ps.staff_id = s.id
  where s.tenant_id = public.my_tenant() and s.active and 'families' = any (public.my_rights())
$$;

-- ------------------------------------------------------------------ load numbers from a sheet (a dry run: nothing is saved)

-- p_lines: [{"name": "...", "phone": "..."}], at most 300. Each line is matched to an active member of staff by name, ignoring case,
-- spacing and punctuation: exactly (how = 'exact'), else closely (how = 'close': every word of the shorter name is a word of the
-- longer). status: new (no number yet), same (already this number), change (has a different number: shown as a change, never
-- applied without a yes), no_match, two_matches, bad_number, twice (the sheet names this person on more than one line).
create or replace function public.staff_numbers_plan(p_lines jsonb)
returns table (ord integer, name text, raw text, staff_id uuid, staff_name text, how text, phone text, current_phone text,
               status text, why text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not 'families' = any (public.my_rights()) then
    raise exception 'Only whoever runs Staff can load numbers';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 300 then
    raise exception 'Load at most 300 lines at a time';
  end if;
  return query
  with people as (
    select s.id, ps.name as pname, ps.phone as pphone,
           regexp_split_to_array(btrim(regexp_replace(lower(ps.name), '[^[:alnum:]]+', ' ', 'g')), ' ') as words
    from staff s join pii.staff ps on ps.staff_id = s.id
    where s.tenant_id = public.my_tenant() and s.active and ps.name is not null
  ),
  lines as (
    select e.ord::integer as ord, left(btrim(coalesce(e.v ->> 'name', '')), 120) as lname, left(btrim(coalesce(e.v ->> 'phone', '')), 40) as lraw,
           regexp_split_to_array(btrim(regexp_replace(lower(coalesce(e.v ->> 'name', '')), '[^[:alnum:]]+', ' ', 'g')), ' ') as words
    from jsonb_array_elements(p_lines) with ordinality as e(v, ord)
  ),
  hits as (
    select l.ord,
           array_agg(p.id order by p.pname) filter (where p.words = l.words) as exact_ids,
           array_agg(p.id order by p.pname) filter (where p.words <> l.words and l.words <> '{""}' and (p.words @> l.words or l.words @> p.words)) as close_ids
    from lines l left join people p on true
    group by l.ord
  ),
  picked as (
    select l.ord, l.lname, l.lraw, internal.indian_mobile(l.lraw) as num,
           case when coalesce(cardinality(h.exact_ids), 0) > 0 then h.exact_ids else coalesce(h.close_ids, '{}') end as ids,
           case when coalesce(cardinality(h.exact_ids), 0) > 0 then 'exact' else 'close' end as how
    from lines l join hits h using (ord)
  ),
  one as (
    select pk.*, case when cardinality(pk.ids) = 1 then pk.ids[1] end as sid from picked pk
  ),
  counted as (
    select o.*, count(*) filter (where o.sid is not null) over (partition by o.sid) as times from one o
  )
  select c.ord, c.lname, c.lraw, c.sid, p.pname, case when c.sid is not null then c.how end, c.num, p.pphone,
         case when cardinality(c.ids) = 0 then 'no_match'
              when cardinality(c.ids) > 1 then 'two_matches'
              when c.num is null then 'bad_number'
              when c.times > 1 then 'twice'
              when p.pphone is null then 'new'
              when p.pphone = c.num then 'same'
              else 'change' end,
         case when cardinality(c.ids) = 0 then 'No one on the staff list has this name'
              when cardinality(c.ids) > 1 then 'More than one person has this name'
              when c.num is null then case when c.lraw = '' then 'No number on this line' else 'Not a mobile number: give ten digits, with or without +91' end
              when c.times > 1 then 'The sheet has this person on more than one line'
              when p.pphone is null then null
              when p.pphone = c.num then 'Already saved'
              else 'Has a different number now' end
  from counted c left join people p on p.id = c.sid
  order by c.ord;
end $$;

-- ------------------------------------------------------------------ the count on the Work line and the app icon

-- Columns the staff chat basics (ADR 0261) also add; added the same way here so this migration works whichever lands first.
alter table chat_member add column if not exists muted_until timestamptz;
alter table chat_member add column if not exists via_mute boolean not null default false;

-- Whether a named person still reads a thread (internal.chat_open_to_me's rule, for someone who is not the signed-in one: the engine's
-- push counts for people nobody is signed in as). A direct chat or room is its members; a class chat its grants today; an event chat
-- who runs it, its task people or a member who spoke in it; a task chat its owner, who asked, a member who spoke, or whoever runs events.
create or replace function internal.chat_open_to(p_thread uuid, p_staff uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select from chat_thread h
    cross join lateral (select internal.school_day(h.tenant_id, now()) as d) w
    cross join lateral (
      select exists (select from role ro join staff s on s.id = p_staff and s.tenant_id = h.tenant_id
                     where ro.tenant_id = h.tenant_id and 'events' = any (ro.rights)
                       and (ro.code = s.role_code or exists (
                            select from staff_role_grant g where g.staff_id = p_staff and g.role_code = ro.code
                              and g.valid_from <= w.d and (g.valid_to is null or g.valid_to > w.d)))) as leads) r
    where h.id = p_thread and exists (select from staff s where s.id = p_staff and s.tenant_id = h.tenant_id and s.active) and (
      h.kind = 'notices'
      or (h.kind in ('direct', 'room') and exists (select from chat_member m where m.thread_id = h.id and m.staff_id = p_staff
                                                    and m.left_at is null))
      or (h.kind = 'class' and (r.leads or exists (
            select from staff_role_grant g where g.staff_id = p_staff and g.school_class_id = h.school_class_id
            and g.valid_from <= w.d and (g.valid_to is null or g.valid_to > w.d))))
      or (h.kind = 'event' and (r.leads or exists (select from school_event e where e.id = h.event_id and e.owner_id = p_staff)
            or exists (select from task t where t.event_id = h.event_id and p_staff in (t.owner_id, t.asked_by))
            or exists (select from chat_member m where m.thread_id = h.id and m.staff_id = p_staff and m.left_at is null and not m.via_mute)))
      or (h.kind = 'task' and (r.leads or exists (select from task t where t.id = h.task_id and (p_staff in (t.owner_id, t.asked_by)
            or t.event_id is not null))
            or exists (select from chat_member m where m.thread_id = h.id and m.staff_id = p_staff and m.left_at is null and not m.via_mute))))
  )
$$;

-- What waits on one person: chats with a message they have not read (their direct chats and rooms, and the task and event chats a
-- mention brought them into) that they still read and have not muted, messages that mention them and are unread (a muted chat still
-- counts a mention), and their open tasks late or due today. A chat they can no longer read (a cover day over, a class given up)
-- counts nothing, so the number can always be cleared. Indexed reads (chat_member_staff, chat_message_thread, task_owner_open).
create or replace function internal.work_badge_count(p_tenant uuid, p_staff uuid)
returns table (chats integer, mentions integer, tasks integer)
language sql stable security definer set search_path = public, pg_temp as $$
  with mine as (
    select m.thread_id, coalesce(m.read_upto, m.joined_at) as since, coalesce(m.muted_until > now(), false) as muted
    from chat_member m
    where m.staff_id = p_staff and m.tenant_id = p_tenant and m.left_at is null and not m.via_mute
      and internal.chat_open_to(m.thread_id, p_staff))
  select
    (select count(*)::integer from mine where not mine.muted and exists (
       select from chat_message x where x.thread_id = mine.thread_id and x.created_at > mine.since
         and x.kind = 'text' and x.withdrawn_at is null and x.author_id is distinct from p_staff)),
    (select count(*)::integer from mine join chat_message x on x.thread_id = mine.thread_id and x.created_at > mine.since
      where p_staff = any (x.mentions) and x.kind = 'text' and x.withdrawn_at is null),
    (select count(*)::integer from task t
      where t.tenant_id = p_tenant and t.owner_id = p_staff and t.state <> 'done'
        and t.due_on is not null and t.due_on <= internal.school_day(p_tenant, now()))
$$;

-- The signed-in person's count, for the menu and the app icon: no row unless Work is open to them.
create or replace function public.work_badge() returns table (chats integer, mentions integer, tasks integer, total integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.chats, b.mentions, b.tasks, b.chats + b.mentions + b.tasks
  from (select internal.work_me() as me, public.my_tenant() as tenant) w
  cross join lateral internal.work_badge_count(w.tenant, w.me) b
  where w.me is not null
$$;

-- The engine's own: the number to put in a Work push for this person. The site never calls it.
create or replace function public.work_badge_of(p_tenant uuid, p_staff uuid) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select b.chats + b.mentions + b.tasks from internal.work_badge_count(p_tenant, p_staff) b
$$;

-- ------------------------------------------------------------------ grants and access

revoke all on function public.push_test_sent(uuid, uuid), public.push_device(text), public.push_confirm(text), public.staff_reach(), public.staff_numbers_plan(jsonb),
  internal.chat_open_to(uuid, uuid), internal.work_badge_count(uuid, uuid), public.work_badge(), public.work_badge_of(uuid, uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.push_device(text), public.push_confirm(text), public.staff_reach(),
      public.staff_numbers_plan(jsonb), public.work_badge() to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function public.work_badge_of(uuid, uuid), public.push_test_sent(uuid, uuid) to app_engine;
  end if;
end $$;

select internal.apply_conventions();
