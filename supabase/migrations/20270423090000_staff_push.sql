-- ADR 0237: phone alerts for parent tickets (Nimish, 15 Dec 2026: "how will a teacher even know a ticket has come",
-- then "Yes, build and apply" on the card for one new table). The console installs on a phone (manifest + service worker)
-- and a member of staff turns alerts on per device; the engine pushes a short alert (level, type, class: no name, no
-- words) when a ticket opens or waits again, to those who see it, and at each escalation step, to the roles it names.
--
-- `staff_push` is one row per device that said yes: its Web Push endpoint and the two keys the browser gave, and whose
-- device it is. An endpoint is the push service's address for that browser; with the keys it lets a sender encrypt a
-- message, but the push service only delivers it with the school's own VAPID signature, which only the engine holds.

create table if not exists staff_push (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  staff_id   uuid not null references staff(id) on delete cascade,
  endpoint   text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh     text not null check (length(p256dh) between 20 and 200),
  auth       text not null check (length(auth) between 8 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_push_staff on staff_push (tenant_id, staff_id);

-- The signed-in member of staff says yes on this device: the row is theirs (a device another person used is now theirs).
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
  on conflict (endpoint) do update set tenant_id = excluded.tenant_id, staff_id = excluded.staff_id,
    p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- The signed-in member of staff turns alerts off on this device (only their own row).
create or replace function public.push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from staff_push where endpoint = p_endpoint and staff_id = (select staff_id from internal.resolve_staff())
$$;

-- The engine's one read: the devices to alert for a ticket. With roles (an escalation step): the devices of the staff
-- holding any of them today by a grant (the same people `pii.ticket_alert_emails` mails). Without: those who see the ticket
-- (`internal.visible_tickets`' rule), its class's staff (a grant on that class today) or, for a ticket with no class, the
-- staff holding a desk reader role by a grant (coordinator, head, founders). Either way only people holding the `tickets`
-- right today (their main role or a grant, as `my_rights`), so an alert never opens a page they cannot see.
create or replace function public.ticket_push_targets(p_tenant uuid, p_ticket uuid, p_roles text[] default null)
returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, pg_temp as $$
  with today as (select internal.school_day(p_tenant, now()) as d),
  t as (select class_label from ticket where id = p_ticket and tenant_id = p_tenant),
  grants as (
    select g.staff_id, g.role_code, g.school_class_id
    from staff_role_grant g
    join staff s on s.id = g.staff_id and s.tenant_id = p_tenant and s.active
    cross join today
    where g.tenant_id = p_tenant and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)
  ),
  ticket_people as (  -- the tickets right, by a grant or by the main role
    select g.staff_id from grants g join role r on r.tenant_id = p_tenant and r.code = g.role_code
    where 'tickets' = any (r.rights)
    union
    select s.id from staff s join role r on r.tenant_id = p_tenant and r.code = s.role_code
    where s.tenant_id = p_tenant and s.active and 'tickets' = any (r.rights)
  ),
  who as (
    select g.staff_id from grants g
    where p_roles is not null and g.role_code = any (p_roles)
    union
    select g.staff_id from grants g, t
    where p_roles is null and t.class_label is not null
      and g.school_class_id in (select sc.id from school_class sc where sc.tenant_id = p_tenant
                                  and internal.class_label(sc.grade_code, sc.section) = t.class_label)
    union
    select g.staff_id from grants g, t
    where p_roles is null and t.class_label is null
      and g.role_code in (select r.role_code from desk_reader r where r.tenant_id = p_tenant)
  )
  select p.endpoint, p.p256dh, p.auth from staff_push p
  where p.tenant_id = p_tenant and p.staff_id in (select staff_id from who intersect select staff_id from ticket_people)
$$;

-- The push service said this device is gone (404 or 410): the engine forgets it.
create or replace function public.ticket_push_gone(p_tenant uuid, p_endpoint text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from staff_push where tenant_id = p_tenant and endpoint = p_endpoint
$$;

-- ------------------------------------------------------------------ grants and access

revoke all on function public.push_subscribe(text, text, text), public.push_unsubscribe(text),
  public.ticket_push_targets(uuid, uuid, text[]), public.ticket_push_gone(uuid, text) from public;
revoke all on staff_push from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site may read it, as every public table (CP-27); it writes only through the two doors, each its own person's
    revoke insert, update, delete, truncate on staff_push from app_web;
    grant execute on function public.push_subscribe(text, text, text), public.push_unsubscribe(text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    revoke insert, update, delete, truncate on staff_push from app_engine;
    grant execute on function public.ticket_push_targets(uuid, uuid, text[]), public.ticket_push_gone(uuid, text) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on staff_push from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on staff_push from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'staff_push', null, null, null, 'school_wide', 'a staff device''s Web Push address and keys, and whose device: no child, no family, no message; the site writes it only through push_subscribe and push_unsubscribe, each the signed-in person''s own; only the engine''s signature makes a push deliverable')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
