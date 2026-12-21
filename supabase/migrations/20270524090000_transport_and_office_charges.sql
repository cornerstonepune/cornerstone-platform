-- Transport as a service the school records, and every fee in the admission fee document as a charge the office can
-- add (ADR 0272; Nimish, 21 Dec 2026: "a route is recorded and the transport fee is simply put in at a monthly level
-- ... it becomes a legit entry ... and the invoice item also gets generated accordingly").
--
-- Until now transport was one copied line per child ("Transport 2026-27", ADR 0158) with no route, no rate and no way
-- for the office to add a child. This file adds, beside the clubs it copies (20270307100000_club_places.sql):
--   * `transport_route`: a route the school runs (its name, the stops it serves in words, its fee a month). The office
--     edits it on Fees › Transport. A fee change applies to the months charged after it; a month already charged keeps
--     its amount (as a club's fee does).
--   * `transport_place`: a child on a route from a month, until a last month (null: until stopped). One route at a time.
--     `stop` is the pickup point in the office's words. A place stopped before its first month has `to_month` the month
--     before `from_month` (it never ran; its charges are reversed).
--   * `fee_charge.transport_place_id`: a transport line says which place it is for (with `service_month`).
--   * `transport_charge(tenant, month, place, actor)`: the one money rule. Charges each place open in `month` (or only
--     `place`) the route's fee as it stands, once: a place with a live line for that month is skipped. One line,
--     kind 'service', service 'transport', label "Transport · <route>, <Month YYYY>", in the fee plan that covers the
--     month, due on the last day of the month before (as daycare and clubs, ADR 0248 item 7). A whole month whatever
--     the start day. → lines charged. Signing up charges the first month at once; `engine fees month-charges` charges
--     every later month (and every club month, which nothing charged after the first: found 21 Dec).
--   * `transport_place_set(tenant, child, route, month, join, stop, actor)`: join (`join` true: on the route from
--     `month`, first month charged at once; a child on another route moves: that place stops from `month`) or stop
--     (`join` false: `month` is the first month without transport; every live line from it on is reversed).
--   * `fee_add_charge(tenant, child, year, type, amount, due_on, label, note, actor)`: the office adds one line of the
--     fee document to a child's year: registration fee, admission fee (one-time, each once a year), seat booking
--     advance, annual fee (an instalment: in a year whose fee the school works out, only through the fee rules or an
--     agreed fee, so refused there), late fee, referral or switching benefit (amount taken off). → the line's id.
--   * `year_place(tenant, child, year, grade, campus, joined_on, note, actor)`: places a child in a year whose fee is
--     the office's (a 'copied' year: 2026-27), so a child who joins mid-year has a programme; the office then adds the
--     year's lines with `fee_add_charge`. A year the school works out (2027-28 on) is placed by the admission handover.
--
-- ADDITIVE ONLY: two tables, one nullable column, five functions, grants and access rows; no row changed. Runs twice.

create table if not exists transport_route (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  name        text not null check (btrim(name) <> ''),
  stops       text not null default '',                                 -- the stops it serves, in the office's words
  monthly_fee numeric(12, 2) not null check (monthly_fee > 0),
  active      boolean not null default true,
  recorded_by text not null check (btrim(recorded_by) <> ''),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists transport_place (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  route_id   uuid not null references transport_route(id),
  child_id   uuid not null references child(id),
  stop       text not null default '',                                  -- the pickup point
  from_month date not null check (from_month = date_trunc('month', from_month)::date),
  to_month   date check (to_month = date_trunc('month', to_month)::date), -- the last month; null: until stopped
  joined_by  text not null check (btrim(joined_by) <> ''),
  stopped_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_month is null or to_month >= (from_month - interval '1 month')::date),
  check ((to_month is null) = (stopped_by is null))
);
create index if not exists transport_place_child_idx on transport_place (child_id);
create index if not exists transport_place_route_idx on transport_place (route_id);
-- one route at a time: one open place per child
create unique index if not exists transport_place_open_idx on transport_place (child_id) where to_month is null;

alter table fee_charge add column if not exists transport_place_id uuid references transport_place(id);
create index if not exists fee_charge_transport_place_idx on fee_charge (transport_place_id) where transport_place_id is not null;

-- ------------------------------------------------------------------ the month's charge

create or replace function transport_charge(p_tenant uuid, p_month date, p_place uuid, p_actor text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare plan uuid; pl record; made integer := 0;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a charge says who made it' using hint = 'transport_no_actor';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a transport month is a calendar month, named by its 1st' using hint = 'transport_bad_month';
  end if;
  select id into plan from fee_plan where tenant_id = p_tenant and p_month between starts_on and ends_on
  order by starts_on desc limit 1;
  if plan is null then
    raise exception 'no fee plan covers %: the office adds the school year first', to_char(p_month, 'FMMonth YYYY')
      using hint = 'transport_no_plan';
  end if;

  for pl in
    select p.id, p.child_id, fc.family_id, r.name, r.monthly_fee
    from transport_place p
    join transport_route r on r.id = p.route_id
    join family_child fc on fc.child_id = p.child_id and fc.tenant_id = p.tenant_id
    join child ch on ch.id = p.child_id and ch.active
    where p.tenant_id = p_tenant and (p_place is null or p.id = p_place)
      and p.from_month <= p_month and (p.to_month is null or p.to_month >= p_month)
      and r.active
    order by p.id
    for update of p
  loop
    continue when exists (
      select 1 from fee_charge c
      where c.transport_place_id = pl.id and c.service_month = p_month and c.kind = 'service'
        and not exists (select 1 from fee_charge x where x.reverses = c.id));
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            transport_place_id, service_month)
    values (p_tenant, plan, pl.family_id, pl.child_id, 'service', 'transport',
            'Transport · ' || pl.name || ', ' || to_char(p_month, 'FMMonth YYYY'), pl.monthly_fee, p_month - 1,
            p_actor, pl.id, p_month);
    made := made + 1;
  end loop;
  return made;
end $$;
revoke execute on function transport_charge(uuid, date, uuid, text) from public;

-- ------------------------------------------------------------------ joining and stopping

-- reverses every live line of a place from a month on (fee_charge is append-only)
create or replace function internal.transport_reverse_from(p_place uuid, p_month date, p_why text, p_actor text)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare live fee_charge; n integer := 0;
begin
  for live in
    select c.* from fee_charge c
    where c.transport_place_id = p_place and c.kind = 'service' and c.service_month >= p_month
      and not exists (select 1 from fee_charge x where x.reverses = c.id)
  loop
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,
                            recorded_by, transport_place_id, service_month)
    values (live.tenant_id, live.plan_id, live.family_id, live.child_id, 'reversal', 'Reversal: ' || live.label,
            -live.amount, live.due_on, live.id, p_why, p_actor, p_place, live.service_month);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function internal.transport_reverse_from(uuid, date, text, text) from public;

create or replace function transport_place_set(p_tenant uuid, p_child uuid, p_route uuid, p_month date, p_join boolean,
                                               p_stop text, p_actor text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare r transport_route; pl transport_place; made transport_place;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a transport place says who set it' using hint = 'transport_no_actor';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a transport month is a calendar month, named by its 1st' using hint = 'transport_bad_month';
  end if;
  if not exists (select 1 from family_child fc join child c on c.id = fc.child_id and c.active
                 where fc.child_id = p_child and fc.tenant_id = p_tenant) then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;

  -- the child's open place, locked: a stop and a charge of it wait for each other
  select * into pl from transport_place where child_id = p_child and tenant_id = p_tenant and to_month is null for update;

  if p_join then
    select * into r from transport_route where id = p_route and tenant_id = p_tenant and active;
    if r.id is null then
      raise exception 'not a route of this school' using hint = 'transport_no_route';
    end if;
    if pl.id is not null and pl.route_id = p_route then
      return pl.id;  -- already on it: the same place, charged once
    end if;
    if exists (select 1 from transport_place p where p.child_id = p_child and p.tenant_id = p_tenant
                 and p.to_month is not null and p.to_month >= p_month and p.from_month <= p.to_month) then
      raise exception 'the child already had transport in %: stop months are kept', to_char(p_month, 'FMMonth YYYY')
        using hint = 'transport_month_taken';
    end if;
    if pl.id is not null then
      -- a move to another route: the old place ends the month before
      perform internal.transport_reverse_from(pl.id, p_month, 'Moved to ' || r.name, p_actor);
      update transport_place set to_month = greatest((p_month - interval '1 month')::date,
                                                     (pl.from_month - interval '1 month')::date),
                                 stopped_by = p_actor, updated_at = now()
      where id = pl.id;
    end if;
    insert into transport_place (tenant_id, route_id, child_id, stop, from_month, joined_by)
    values (p_tenant, p_route, p_child, btrim(coalesce(p_stop, '')), p_month, p_actor)
    returning * into made;
    perform transport_charge(p_tenant, p_month, made.id, p_actor);
    return made.id;
  end if;

  if pl.id is null then
    raise exception 'the child has no transport to stop' using hint = 'transport_not_on';
  end if;
  perform internal.transport_reverse_from(pl.id, p_month, 'Transport stopped', p_actor);
  update transport_place set to_month = greatest((p_month - interval '1 month')::date,
                                                 (pl.from_month - interval '1 month')::date),
                             stopped_by = p_actor, updated_at = now()
  where id = pl.id;
  return pl.id;
end $$;
revoke execute on function transport_place_set(uuid, uuid, uuid, date, boolean, text, text) from public;

-- ------------------------------------------------------------------ the office adds a line of the fee document

create or replace function fee_add_charge(p_tenant uuid, p_child uuid, p_year text, p_type text, p_amount numeric,
                                          p_due_on date, p_label text, p_note text, p_actor text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  fp fee_plan; fam uuid; made uuid; lbl text; seq integer;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a charge says who added it' using hint = 'charge_no_actor';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'an amount is above 0, in rupees and paise' using hint = 'charge_amount';
  end if;
  if p_due_on is null then
    raise exception 'a charge has a due date' using hint = 'charge_due';
  end if;
  select * into fp from fee_plan where tenant_id = p_tenant and year_label = p_year;
  if fp.id is null then
    raise exception 'no fee year %', p_year using hint = 'charge_year';
  end if;
  select fc.family_id into fam from family_child fc join child c on c.id = fc.child_id and c.active
  where fc.child_id = p_child and fc.tenant_id = p_tenant;
  if fam is null then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;
  if p_type in ('late_fee', 'referral', 'switching') and note is null then
    raise exception 'say why: a late fee or a benefit always has a reason' using hint = 'charge_note';
  end if;
  lbl := nullif(btrim(coalesce(p_label, '')), '');

  if p_type in ('registration', 'admission') then
    if exists (select 1 from fee_charge c where c.plan_id = fp.id and c.child_id = p_child and c.kind = 'one_time'
                 and c.one_time_code = p_type) then
      raise exception 'the % fee is charged once a year', p_type using hint = 'charge_once';
    end if;
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, one_time_code, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'one_time', p_type,
            coalesce(lbl, case p_type when 'registration' then 'Registration fee' else 'Admission fee (one-time)' end),
            p_amount, p_due_on, note, p_actor)
    returning id into made;
  elsif p_type in ('seat', 'annual_fee') then
    if fp.rules = 'computed' then
      raise exception '% fees come from the fee rules: change them with Set agreed fee', p_year
        using hint = 'charge_computed';
    end if;
    if p_type = 'seat' and exists (
      select 1 from fee_charge c where c.plan_id = fp.id and c.child_id = p_child and c.kind = 'instalment'
        and c.instalment_seq = 1 and not exists (select 1 from fee_charge x where x.reverses = c.id)) then
      raise exception 'the child already has a seat booking advance this year' using hint = 'charge_once';
    end if;
    select case when p_type = 'seat' then 1
                else greatest(1, coalesce(max(c.instalment_seq), 1)) + 1 end
    into seq from fee_charge c where c.plan_id = fp.id and c.child_id = p_child and c.kind = 'instalment';
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'instalment', seq,
            coalesce(lbl, case p_type when 'seat' then 'Seat booking advance' else 'Annual fee' end),
            p_amount, p_due_on, note, p_actor)
    returning id into made;
  elsif p_type = 'late_fee' then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, note, recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'late_fee', coalesce(lbl, 'Late payment fee'), p_amount, p_due_on, note,
            p_actor)
    returning id into made;
  elsif p_type in ('referral', 'switching') then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'benefit', p_type,
            coalesce(lbl, case p_type when 'referral' then 'Referral benefit' else 'Switching benefit' end),
            -p_amount, p_due_on, note, p_actor)
    returning id into made;
  else
    raise exception 'not a kind of charge: %', p_type using hint = 'charge_type';
  end if;
  return made;
end $$;
revoke execute on function fee_add_charge(uuid, uuid, text, text, numeric, date, text, text, text) from public;

-- ------------------------------------------------------------------ placing a child in the office's year

create or replace function year_place(p_tenant uuid, p_child uuid, p_year text, p_grade text, p_campus uuid,
                                      p_joined_on date, p_note text, p_actor text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare y academic_year; fp fee_plan; made uuid;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a placement says who made it' using hint = 'place_no_actor';
  end if;
  if btrim(coalesce(p_note, '')) = '' then
    raise exception 'say why: the office''s placement always has a reason' using hint = 'place_note';
  end if;
  select * into y from academic_year where tenant_id = p_tenant and label = p_year;
  select * into fp from fee_plan where tenant_id = p_tenant and year_label = p_year;
  if y.id is null or fp.id is null then
    raise exception 'no school year %', p_year using hint = 'place_year';
  end if;
  if fp.rules <> 'copied' then
    raise exception 'a child joins % through the admission handover', p_year using hint = 'place_computed';
  end if;
  if p_joined_on is null or p_joined_on not between fp.starts_on and fp.ends_on then
    raise exception 'the joining date is inside %', p_year using hint = 'place_date';
  end if;
  if not exists (select 1 from family_child fc join child c on c.id = fc.child_id and c.active
                 where fc.child_id = p_child and fc.tenant_id = p_tenant) then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;
  if not exists (select 1 from grade where tenant_id = p_tenant and code = p_grade) then
    raise exception 'not a grade of this school' using hint = 'place_grade';
  end if;
  if not exists (select 1 from campus where tenant_id = p_tenant and id = p_campus) then
    raise exception 'not a campus of this school' using hint = 'place_campus';
  end if;
  if exists (select 1 from year_programme where child_id = p_child and academic_year_id = y.id) then
    raise exception 'the child is already placed in %', p_year using hint = 'place_already';
  end if;
  insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, joined_on, intake, set_by,
                              note, recorded_by)
  values (p_tenant, p_child, y.id, p_grade, p_campus, p_joined_on, 'new', 'office', btrim(p_note), p_actor)
  returning id into made;
  return made;
end $$;
revoke execute on function year_place(uuid, uuid, text, text, uuid, date, text, text) from public;

-- ------------------------------------------------------------------ grants and access

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on transport_route, transport_place to app_engine;
    grant execute on function transport_charge(uuid, date, uuid, text),
      transport_place_set(uuid, uuid, uuid, date, boolean, text, text) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on transport_route, transport_place to app_web;
    -- the office keeps the route list; a child joins or stops only through transport_place_set
    grant insert, update on transport_route to app_web;
    grant execute on function transport_place_set(uuid, uuid, uuid, date, boolean, text, text),
      fee_add_charge(uuid, uuid, text, text, numeric, date, text, text, text),
      year_place(uuid, uuid, text, text, uuid, date, text, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'transport_route', null, null, null, 'school_wide', 'the school''s own list of bus routes and their fees'),
  ('public', 'transport_place', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
