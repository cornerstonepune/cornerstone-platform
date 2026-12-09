-- A child in an after-school club, month to month, and its monthly charge (SO-care frame 7, ticket #1138; ADR 0157,
-- ADR 0159 items 12 and 13, ADR 0170).
--
-- `club`, `club_session` and `club_place` are live (20270303090000_care_and_clubs). This file adds the rules every door
-- shares, so the parent's page, the office's desk and the engine cannot differ:
--   * `club_charge(tenant, month, place, actor)`: the one money rule. Charges each place of the school that is open in
--     `month` (or only `place`, when given) the club's `monthly_fee` as it stands, once: a place with a live (not
--     reversed) club line for that month is skipped. One `fee_charge` line, `service = 'after_school'`, with its
--     `club_place_id` and `service_month`, in the fee plan that covers the month, due on the month's booking-window close
--     (`care.booking_window`, the 25th of the month before). A club whose fee is 0, a club no longer active and a child
--     no longer active are not charged. → lines charged.
--     The joining door calls it for the first month; each later month is charged by calling it once its window opens
--     (the 1st of the month before; ADR 0170 item 3: the monthly run is a follow-up, not this file).
--   * `club_place_set(tenant, child, club, month, join, actor, office)`: joins (`join` true: the place runs from `month`,
--     its first month charged at once) or stops (`join` false: `month` is the first month without the club; months
--     already charged before it stay; a live line for `month` or later is reversed) one child's place in one club.
--     Joining twice is the same place and one charge. Joining is refused for a child under the club's minimum age (in
--     whole months on the day before the 1st, as daycare reads it) and for a club full in that month. A parent's call
--     (`office` false) is refused once that month's window has closed, in words that send them to WhatsApp. Every
--     refusal carries a hint the page maps (club_window_closed, club_too_young, club_full, club_no_birthday,
--     club_first_month, club_already_in, club_not_in; and, for what a parent cannot cause, club_not_found, club_no_plan,
--     club_no_window, club_no_actor, club_bad_month); the page never reads the words.
--   * `pii.parent_clubs(parent)`: the parent's read (club_place is the family record's kind: the site reads it only
--     here): one row per active child of their own family and active club of the school, with the month a join would
--     start (the first month whose window has not closed: after the 25th, the month after next), whether the child is
--     old enough then (and whether no birthday is on record), whether the club is full then, and the child's place that
--     is open or still running in the join month (a stopped place keeps its months: after "Stop after January" the
--     January place still shows, with its `to_month`), with the last month already charged and, for an open place only,
--     `stop_month`: the month a stop sends (the later of the join month and the month after the place's first), so the
--     page labels it "Stop after <the month before>". Logs each birthday read.
--   * `pii.parent_club(parent, child, club, month, join)`: the parent's door: a child of their own family only.
--
-- A club hour inside a daycare day is not daycare (ADR 0159 item 13): `care_book` never reads `club_session`; nothing
-- here changes it. ADDITIVE ONLY: one index and four functions; no table, no column, no row changed. Runs twice.

-- one open place per child per club (an open place has no last month yet)
create unique index if not exists club_place_open_idx on club_place (club_id, child_id) where to_month is null;

-- The month's charge for every place of the school open in it, or for one place. → the number of lines charged.
create or replace function club_charge(p_tenant uuid, p_month date, p_place uuid, p_actor text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  win jsonb; closes date; plan uuid; pl record; made integer := 0;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a charge says who made it' using hint = 'club_no_actor';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a club month is a calendar month, named by its 1st' using hint = 'club_bad_month';
  end if;
  select value into win from config where tenant_id = p_tenant and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)' using hint = 'club_no_window';
  end if;
  closes := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);
  select id into plan from fee_plan where tenant_id = p_tenant and p_month between starts_on and ends_on
  order by starts_on desc limit 1;
  if plan is null then
    raise exception 'no fee plan covers %: the office adds the school year first', to_char(p_month, 'FMMonth YYYY')
      using hint = 'club_no_plan';
  end if;

  for pl in
    select p.id, p.child_id, fc.family_id, k.name, k.monthly_fee
    from club_place p
    join club k on k.id = p.club_id
    join family_child fc on fc.child_id = p.child_id and fc.tenant_id = p.tenant_id
    join child ch on ch.id = p.child_id and ch.active
    where p.tenant_id = p_tenant and (p_place is null or p.id = p_place)
      and p.from_month <= p_month and (p.to_month is null or p.to_month >= p_month)
      and k.active and k.monthly_fee > 0
    order by p.id
    for update of p
  loop
    continue when exists (
      select 1 from fee_charge c
      where c.club_place_id = pl.id and c.service_month = p_month and c.kind = 'service'
        and not exists (select 1 from fee_charge x where x.reverses = c.id));
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            club_place_id, service_month)
    values (p_tenant, plan, pl.family_id, pl.child_id, 'service', 'after_school',
            pl.name || ', ' || to_char(p_month, 'FMMonth YYYY'), pl.monthly_fee, closes, p_actor, pl.id, p_month);
    made := made + 1;
  end loop;
  return made;
end $$;
revoke execute on function club_charge(uuid, date, uuid, text) from public;

-- Joins or stops one child's place in one club from a month. → the place's id.
create or replace function club_place_set(p_tenant uuid, p_child uuid, p_club uuid, p_month date, p_join boolean,
                                          p_actor text, p_office boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  win jsonb; closes date; k club; pl club_place; bday date; age_months integer; live fee_charge;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a club place says who set it' using hint = 'club_no_actor';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a club month is a calendar month, named by its 1st' using hint = 'club_bad_month';
  end if;
  if not exists (select 1 from family_child fc join child c on c.id = fc.child_id and c.active
                 where fc.child_id = p_child and fc.tenant_id = p_tenant) then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;
  -- one club at a time: two joins of the same club wait for each other, so a place and a capacity are counted once
  select * into k from club where id = p_club and tenant_id = p_tenant and active for update;
  if k.id is null then
    raise exception 'not a club of this school' using hint = 'club_not_found';
  end if;

  select value into win from config where tenant_id = p_tenant and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)' using hint = 'club_no_window';
  end if;
  closes := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);
  if not p_office and internal.school_day(p_tenant, now()) > closes then
    -- the page names this refusal by its hint and builds its sentence from the detail (the close date), never the words
    raise exception '% club places closed on %. To join or stop a club, message the school on WhatsApp.',
      to_char(p_month, 'FMMonth'), to_char(closes, 'FMDD Mon')
      using hint = 'club_window_closed', detail = closes::text;
  end if;

  -- locked: a stop and a charge of the same place wait for each other, so no live charge outlives the stop
  select * into pl from club_place where club_id = p_club and child_id = p_child and to_month is null for update;

  if p_join then
    if pl.id is not null then
      return pl.id;  -- already in it: the same place, charged once
    end if;
    if exists (select 1 from club_place p where p.club_id = p_club and p.child_id = p_child and p.to_month >= p_month) then
      raise exception 'the child is already in % in %', k.name, to_char(p_month, 'FMMonth')
      using hint = 'club_already_in';
    end if;
    insert into access_log (tenant_id, actor, child_id, action) values (p_tenant, p_actor, p_child, 'read_birthday');
    select birthday into bday from pii.child where child_id = p_child;
    if k.min_age_months > 0 then
      if bday is null then
        raise exception 'the child has no birthday on record: the office adds it first' using hint = 'club_no_birthday';
      end if;
      age_months := (extract(year from age(p_month - 1, bday)) * 12 + extract(month from age(p_month - 1, bday)))::int;
      if age_months < k.min_age_months then
        raise exception '% is from age %', k.name,
          case when k.min_age_months % 12 = 0 then (k.min_age_months / 12)::text
               else (k.min_age_months / 12)::text || ' years ' || (k.min_age_months % 12)::text || ' months' end
          using hint = 'club_too_young';
      end if;
    end if;
    if k.capacity is not null and (select count(*) from club_place p where p.club_id = p_club
                                     and p.from_month <= p_month and (p.to_month is null or p.to_month >= p_month))
                                  >= k.capacity then
      raise exception '% is full for %', k.name, to_char(p_month, 'FMMonth') using hint = 'club_full';
    end if;
    insert into club_place (tenant_id, club_id, child_id, from_month, joined_by)
    values (p_tenant, p_club, p_child, p_month, p_actor)
    returning * into pl;
    perform club_charge(p_tenant, p_month, pl.id, p_actor);
    return pl.id;
  end if;

  if pl.id is null then
    raise exception 'the child is not in %', k.name using hint = 'club_not_in';
  elsif p_month <= pl.from_month then
    raise exception 'a place is stopped after its first month (%): message the school on WhatsApp',
      to_char(pl.from_month, 'FMMonth') using hint = 'club_first_month';
  end if;
  -- a month already charged from `p_month` on is reversed (fee_charge is append-only)
  for live in
    select c.* from fee_charge c
    where c.club_place_id = pl.id and c.kind = 'service' and c.service_month >= p_month
      and not exists (select 1 from fee_charge x where x.reverses = c.id)
  loop
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,
                            recorded_by, club_place_id, service_month)
    values (live.tenant_id, live.plan_id, live.family_id, live.child_id, 'reversal', 'Reversal: ' || live.label,
            -live.amount, live.due_on, live.id, 'Club stopped', p_actor, pl.id, live.service_month);
  end loop;
  update club_place set to_month = (p_month - interval '1 month')::date, stopped_by = p_actor, updated_at = now()
  where id = pl.id;
  return pl.id;
end $$;
revoke execute on function club_place_set(uuid, uuid, uuid, date, boolean, text, boolean) from public;

-- The parent's read: their own children against the school's active clubs. Logs each birthday read.
-- (dropped first: its columns grew while unmerged, and `create or replace` cannot change a function's columns)
drop function if exists pii.parent_clubs(uuid);
create function pii.parent_clubs(p_parent uuid)
returns table (child_id uuid, club_id uuid, club text, min_age_months integer, monthly_fee numeric, sessions jsonb,
               join_month date, closes_on date, old_enough boolean, no_birthday boolean, is_full boolean, place_id uuid,
               from_month date, to_month date, last_charged date, stop_month date)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
#variable_conflict use_column
declare me public.parent; win jsonb; today date; nxt date; m date; c date;
begin
  select * into me from public.parent where id = p_parent;
  if me.id is null then
    return;
  end if;
  select value into win from public.config where tenant_id = me.tenant_id and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)' using hint = 'club_no_window';
  end if;
  today := internal.school_day(me.tenant_id, now());
  -- the first month whose window has not closed: next month until its close, then the month after
  nxt := (date_trunc('month', today) + interval '1 month')::date;
  m := nxt;
  c := least((m - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), m - 1);
  if today > c then
    m := (nxt + interval '1 month')::date;
    c := least((m - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), m - 1);
  end if;

  insert into public.access_log (tenant_id, actor, child_id, action)
  select me.tenant_id, 'parent ' || p_parent, fc.child_id, 'read_birthday'
  from public.family_child fc join public.child ch on ch.id = fc.child_id and ch.active
  where fc.family_id = me.family_id;

  return query
  with kids as (
    select fc.child_id, pc.birthday is null as no_birthday,
           (extract(year from age(m - 1, pc.birthday)) * 12 + extract(month from age(m - 1, pc.birthday)))::int as months
    from public.family_child fc
    join public.child ch on ch.id = fc.child_id and ch.active
    left join pii.child pc on pc.child_id = fc.child_id
    where fc.family_id = me.family_id
  )
  select k.child_id, cl.id, cl.name, cl.min_age_months, cl.monthly_fee,
         (select coalesce(jsonb_agg(jsonb_build_object('weekday', s.weekday, 'starts_at', to_char(s.starts_at, 'HH24:MI'),
                                                       'ends_at', to_char(s.ends_at, 'HH24:MI'))
                                    order by s.weekday, s.starts_at), '[]'::jsonb)
          from public.club_session s where s.club_id = cl.id),
         m, c,
         cl.min_age_months = 0 or coalesce(k.months >= cl.min_age_months, false),
         k.no_birthday,
         cl.capacity is not null and (select count(*) from public.club_place q where q.club_id = cl.id
                                        and q.from_month <= m and (q.to_month is null or q.to_month >= m)) >= cl.capacity,
         p.id, p.from_month, p.to_month,
         (select max(f.service_month) from public.fee_charge f
          where f.club_place_id = p.id and f.kind = 'service'
            and not exists (select 1 from public.fee_charge x where x.reverses = f.id)),
         -- the first month a stop can take: a month whose window is open, and never the place's first month
         case when p.id is not null and p.to_month is null then greatest(m, (p.from_month + interval '1 month')::date) end
  from kids k
  cross join public.club cl
  -- the place open or still running in the join month (a stopped place still runs to its last month); the earliest,
  -- so a place the office opened for a later month never doubles the row
  left join lateral (
    select q.id, q.from_month, q.to_month from public.club_place q
    where q.club_id = cl.id and q.child_id = k.child_id and (q.to_month is null or q.to_month >= m)
    order by q.from_month limit 1
  ) p on true
  where cl.tenant_id = me.tenant_id and cl.active
  order by k.child_id, cl.name;
end $$;

-- The parent's door: joins or stops a club for a child of their own family, inside the month's window. → the place's id.
create or replace function pii.parent_club(p_parent uuid, p_child uuid, p_club uuid, p_month date, p_join boolean)
returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare t uuid;
begin
  select p.tenant_id into t from public.parent p
  join public.family_child fc on fc.family_id = p.family_id and fc.child_id = p_child
  where p.id = p_parent;
  if t is null then
    raise exception 'not a child of this family' using errcode = '42501';
  end if;
  return public.club_place_set(t, p_child, p_club, p_month, p_join, 'parent ' || p_parent, false);
end $$;

revoke all on function pii.parent_clubs(uuid), pii.parent_club(uuid, uuid, uuid, date, boolean) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function club_charge(uuid, date, uuid, text),
      club_place_set(uuid, uuid, uuid, date, boolean, text, boolean) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the parent's two doors only; the office's Clubs tab (not drawn yet) will add club_place_set when it is built
    grant execute on function pii.parent_clubs(uuid), pii.parent_club(uuid, uuid, uuid, date, boolean) to app_web;
  end if;
end $$;
