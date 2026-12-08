-- Leave and cover (SO-leave, ADR 0167).
--
--   * `leave_request`: a member of staff asks for days away (whole days, or the first or second half of one day), of a
--     kind, with a note. Decided once: approved or declined by a coordinator (never by the person asking), or withdrawn
--     by the person while it is still waiting. A decline says why, in words the person reads.
--   * A gap is one class on one day: the class an approved person is class educator of, or a class whose timetabled
--     lesson (session) they lead that day. Worked out by `leave_gaps`, never stored.
--   * A cover is a `staff_role_grant` of the existing role `cover_educator` for that class, valid that one day: no new
--     table, and the cover educator can open that class's children for the day through the usual access rules.
--
-- Functions, each the one door for its rule: leave_ask, leave_decide, leave_gaps, cover_name.
-- ADDITIVE ONLY: one table, four functions, grants and access rows. Written to run twice.

create table if not exists leave_request (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  staff_id    uuid not null references staff(id),
  from_on     date not null,
  to_on       date not null,
  part        text not null default 'whole' check (part in ('whole', 'first_half', 'second_half')),
  kind        text not null check (kind in ('sick', 'personal', 'family', 'training', 'other')),
  note        text check (note is null or length(note) <= 500),
  status      text not null default 'waiting' check (status in ('waiting', 'approved', 'declined', 'withdrawn')),
  decided_by  text,
  decided_at  timestamptz,
  reason      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (to_on >= from_on),
  check (part = 'whole' or to_on = from_on),                         -- a half day is one day
  check ((status = 'waiting') = (decided_at is null) and (decided_at is null) = (decided_by is null)),
  check (status <> 'declined' or btrim(coalesce(reason, '')) <> '')   -- a decline says why
);
create index if not exists leave_request_staff_idx on leave_request (staff_id, from_on);
create index if not exists leave_request_days_idx on leave_request (tenant_id, from_on, to_on) where status = 'approved';
comment on table leave_request is 'A member of staff''s request for days away (ADR 0167): decided once by a coordinator, or withdrawn while waiting. Gaps and covers are not stored here: gaps are worked out from approved requests, class-educator grants and the timetable; a cover is a one-day cover_educator grant.';

-- The person asks. Refused: a day already in another waiting or approved request of theirs.
create or replace function leave_ask(p_staff uuid, p_from date, p_to date, p_part text, p_kind text, p_note text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid; new_id uuid;
begin
  select tenant_id into t from staff where id = p_staff and active;
  if t is null then
    raise exception 'no such member of staff';
  end if;
  if exists (select from leave_request r where r.staff_id = p_staff and r.status in ('waiting', 'approved')
             and r.from_on <= p_to and r.to_on >= p_from) then
    raise exception 'these days are already in another request of yours';
  end if;
  insert into leave_request (tenant_id, staff_id, from_on, to_on, part, kind, note)
  values (t, p_staff, p_from, p_to, coalesce(p_part, 'whole'), p_kind, nullif(btrim(coalesce(p_note, '')), ''))
  returning leave_request.id into new_id;
  return new_id;
end $$;

-- Decided once. 'approved' / 'declined': by a coordinator, deputy coordinator, head or founder (a role grant in force
-- today, or the person's own role), never the person asking. 'withdrawn': by the person asking, while it waits.
create or replace function leave_decide(p_request uuid, p_status text, p_reason text, p_actor_staff uuid,
                                        p_actor text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r leave_request%rowtype; today date;
begin
  select * into r from leave_request where id = p_request for update;
  if r.id is null then
    raise exception 'no such request';
  end if;
  if r.status <> 'waiting' then
    raise exception 'this request was already %', r.status;
  end if;
  today := internal.school_day(r.tenant_id, now());
  if p_status = 'withdrawn' then
    if p_actor_staff is distinct from r.staff_id then
      raise exception 'only the person who asked withdraws a request';
    end if;
  elsif p_status in ('approved', 'declined') then
    if p_actor_staff = r.staff_id then
      raise exception 'a request is decided by a coordinator, never by the person asking';
    end if;
    if not exists (select from staff s where s.id = p_actor_staff and s.tenant_id = r.tenant_id and s.active
                   and s.role_code in ('coordinator', 'deputy_coordinator', 'head', 'founder'))
       and not exists (select from staff_role_grant g where g.staff_id = p_actor_staff and g.tenant_id = r.tenant_id
                       and g.role_code in ('coordinator', 'deputy_coordinator', 'head', 'founder')
                       and g.valid_from <= today and (g.valid_to is null or g.valid_to >= today)) then
      raise exception 'only a coordinator decides leave';
    end if;
    if p_status = 'declined' and btrim(coalesce(p_reason, '')) = '' then
      raise exception 'a decline says why, in words the person reads';
    end if;
  else
    raise exception 'a request is approved, declined or withdrawn';
  end if;
  update leave_request set status = p_status, reason = nullif(btrim(coalesce(p_reason, '')), ''),
    decided_by = btrim(p_actor), decided_at = now(), updated_at = now()
  where id = r.id;
end $$;

-- Every gap from p_from to p_to: one class on one day left by an approved request, why (the person is its class
-- educator, and/or leads lessons in it that day), how many lessons, and who covers it (cover_educator grants in force
-- that day). Days from the request's dates; a weekend day only when the timetable has a lesson on it.
create or replace function leave_gaps(p_tenant uuid, p_from date, p_to date)
returns table (on_date date, class_id uuid, away_staff_id uuid, request_id uuid, class_educator boolean, lessons integer,
               covered_by uuid[])
language sql stable security definer set search_path = public, pg_temp as $$
  with away as (
    select r.id, r.staff_id, d::date as on_date
    from leave_request r, generate_series(greatest(r.from_on, p_from), least(r.to_on, p_to), interval '1 day') d
    where r.tenant_id = p_tenant and r.status = 'approved' and r.from_on <= p_to and r.to_on >= p_from
  ), lessons as (
    select a.id, a.staff_id, a.on_date, s.school_class_id as class_id, count(*)::int as n
    from away a join school_day sd on sd.tenant_id = p_tenant and sd.on_date = a.on_date
    join session s on s.school_day_id = sd.id and s.led_by_staff_id = a.staff_id
    group by 1, 2, 3, 4
  ), taught as (
    select a.id, a.staff_id, a.on_date, g.school_class_id as class_id
    from away a join staff_role_grant g on g.staff_id = a.staff_id and g.role_code = 'class_teacher'
      and g.valid_from <= a.on_date and (g.valid_to is null or g.valid_to >= a.on_date)
    where extract(isodow from a.on_date) < 6
  ), gaps as (
    select coalesce(t.on_date, l.on_date) as on_date, coalesce(t.class_id, l.class_id) as class_id,
           coalesce(t.staff_id, l.staff_id) as staff_id, coalesce(t.id, l.id) as request_id,
           t.class_id is not null as class_educator, coalesce(l.n, 0) as lessons
    from taught t full join lessons l on l.id = t.id and l.on_date = t.on_date and l.class_id = t.class_id
  )
  select g.on_date, g.class_id, g.staff_id, g.request_id, g.class_educator, g.lessons,
         coalesce((select array_agg(c.staff_id order by c.created_at) from staff_role_grant c
                   where c.role_code = 'cover_educator' and c.school_class_id = g.class_id
                     and c.valid_from <= g.on_date and c.valid_to >= g.on_date), '{}')
  from gaps g order by g.on_date, g.class_id
$$;

-- Names who covers a class on a day: a cover_educator grant for that one day, by a person who decides leave (the
-- same rule as leave_decide: a grant gives the cover the class's children for that day, so the door checks who asks).
-- Refused: anyone else, a cover who is not active staff of the school, someone on approved leave that day, or a cover
-- for a day that has gone.
create or replace function cover_name(p_class uuid, p_on date, p_cover_staff uuid, p_actor_staff uuid, p_actor text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid; new_id uuid; today date;
begin
  select tenant_id into t from school_class where id = p_class;
  if t is null then
    raise exception 'no such class';
  end if;
  today := internal.school_day(t, now());
  if not exists (select from staff s where s.id = p_actor_staff and s.tenant_id = t and s.active
                 and s.role_code in ('coordinator', 'deputy_coordinator', 'head', 'founder'))
     and not exists (select from staff_role_grant g join staff s on s.id = g.staff_id and s.active
                     where g.staff_id = p_actor_staff and g.tenant_id = t
                       and g.role_code in ('coordinator', 'deputy_coordinator', 'head', 'founder')
                       and g.valid_from <= today and (g.valid_to is null or g.valid_to >= today)) then
    raise exception 'only a coordinator names a cover';
  end if;
  if not exists (select from staff s where s.id = p_cover_staff and s.tenant_id = t and s.active) then
    raise exception 'a cover is an active member of this school''s staff';
  end if;
  if p_on < today then
    raise exception 'a cover is named for today or a day ahead';
  end if;
  if exists (select from leave_request r where r.staff_id = p_cover_staff and r.status = 'approved'
             and r.from_on <= p_on and r.to_on >= p_on) then
    raise exception 'this person is on leave that day';
  end if;
  insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, valid_to, granted_by)
  values (t, p_cover_staff, 'cover_educator', p_class, p_on, p_on, btrim(p_actor))
  returning staff_role_grant.id into new_id;
  return new_id;
end $$;

revoke execute on function leave_ask(uuid, date, date, text, text, text),
  leave_decide(uuid, text, text, uuid, text), leave_gaps(uuid, date, date), cover_name(uuid, date, uuid, uuid, text)
  from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on leave_request to app_web;
    grant execute on function leave_ask(uuid, date, date, text, text, text),
      leave_decide(uuid, text, text, uuid, text), leave_gaps(uuid, date, date), cover_name(uuid, date, uuid, uuid, text)
      to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on leave_request to app_engine;
    grant execute on function leave_gaps(uuid, date, date) to app_engine;
  end if;
end $$;

-- About a member of staff, as their grants: the person and the 'everything' group (coordinators) see it.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'leave_request', 'staff', 'staff_id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
