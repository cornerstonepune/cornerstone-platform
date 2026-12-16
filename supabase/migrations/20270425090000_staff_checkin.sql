-- ADR 0239: a teacher checks in from My day (Nimish, 16 Dec 2026: "the moment they log in, like the Wi-Fi network of the
-- school, ... it just pops up saying that you are in, just confirm ... in case if they are not on the school Wi-Fi ... at
-- least they have an option to do that"). A web page cannot read the Wi-Fi's name or run in the background, but every phone
-- on the school's Wi-Fi reaches the site from the school's one internet address. So: the first open of the day from that
-- address asks "You're at school?" and one tap checks in ('wifi'); anywhere else My day offers the same tap ('button').
--
-- `staff_checkin` is one row per person per school day: when they checked in and how. The school's addresses are a
-- config row (`staff.school_networks`, {"ips": [...]}) that a person holding the `setup` right adds from school with one tap.

create table if not exists staff_checkin (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  staff_id   uuid not null references staff(id) on delete cascade,
  on_date    date not null,
  at         timestamptz not null default now(),
  how        text not null check (how in ('wifi', 'button')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, staff_id, on_date)
);
create index if not exists staff_checkin_day on staff_checkin (tenant_id, on_date);

-- Whether an address is one of the school's (the web passes the address the request came from).
create or replace function internal.school_network(p_tenant uuid, p_ip text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_ip <> '' and exists (
    select from config c, jsonb_array_elements_text(coalesce(c.value -> 'ips', '[]'::jsonb)) ip
    where c.tenant_id = p_tenant and c.key = 'staff.school_networks' and ip = p_ip), false)
$$;

-- The signed-in person's check-in today, if any, and whether this address is the school's.
create or replace function public.my_checkin(p_ip text)
returns table (at timestamptz, how text, at_school boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select k.at, k.how, internal.school_network(me.tenant_id, p_ip)
  from internal.resolve_staff() me
  left join staff_checkin k on k.tenant_id = me.tenant_id and k.staff_id = me.staff_id
    and k.on_date = internal.school_day(me.tenant_id, now())
  where me.staff_id is not null
$$;

-- The signed-in person checks in for today: 'wifi' when the address is the school's, else 'button'. A second tap keeps the
-- first time. Returns the time kept.
create or replace function public.staff_check_in(p_ip text) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; kept timestamptz;
begin
  select staff_id, tenant_id into me from internal.resolve_staff();
  if me.staff_id is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into staff_checkin (tenant_id, staff_id, on_date, how)
  values (me.tenant_id, me.staff_id, internal.school_day(me.tenant_id, now()),
          case when internal.school_network(me.tenant_id, p_ip) then 'wifi' else 'button' end)
  on conflict (tenant_id, staff_id, on_date) do nothing;
  select k.at into kept from staff_checkin k
  where k.tenant_id = me.tenant_id and k.staff_id = me.staff_id and k.on_date = internal.school_day(me.tenant_id, now());
  return kept;
end $$;

-- A person holding `setup` says "this is the school's Wi-Fi": the address they are on joins the school's list.
create or replace function public.school_network_add(p_ip text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record;
begin
  select staff_id, tenant_id into me from internal.resolve_staff();
  if me.staff_id is null or not ('setup' = any (public.my_rights())) then
    raise exception 'only School setup may name the school''s Wi-Fi' using errcode = '42501';
  end if;
  if coalesce(p_ip, '') = '' or length(p_ip) > 64 then
    raise exception 'no address' using errcode = '22023';
  end if;
  insert into config (tenant_id, key, value, description)
  values (me.tenant_id, 'staff.school_networks', jsonb_build_object('ips', jsonb_build_array(p_ip)),
          'The school''s internet addresses: a phone on the school Wi-Fi reaching the site from one of them is asked to check in (ADR 0239).')
  on conflict (tenant_id, key) do update
    set value = jsonb_build_object('ips', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
      from jsonb_array_elements_text(coalesce(config.value -> 'ips', '[]'::jsonb) || jsonb_build_array(p_ip)) x)),
        updated_at = now();
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.school_network(uuid, text), public.my_checkin(text), public.staff_check_in(text),
  public.school_network_add(text) from public;
revoke all on staff_checkin from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site may read it, as every public table (CP-27); it writes only through the doors, each the signed-in person's own
    revoke insert, update, delete, truncate on staff_checkin from app_web;
    grant execute on function public.my_checkin(text), public.staff_check_in(text), public.school_network_add(text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    revoke insert, update, delete, truncate on staff_checkin from app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on staff_checkin from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on staff_checkin from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'staff_checkin', null, null, null, 'school_wide', 'when a member of staff checked in each school day and whether from the school Wi-Fi: no child, no family, no address; the site writes it only through staff_check_in, the signed-in person''s own')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
