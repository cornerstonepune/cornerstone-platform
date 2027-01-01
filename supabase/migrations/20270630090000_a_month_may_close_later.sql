-- January's daycare and clubs stay open to parents until the end of 5 January 2027 (Nimish, 1 Jan 2027: "dont close the bookings just yet,
-- extend the date till 5th january for now").
--
-- A month's booking closed on `closes_on_day` of the month before, and never later than that month's last day, so no setting could keep a month
-- open once it had begun. Config `care.late_close` now names a month and its own last day, {"2027-01": "2027-01-05"}; a month not in it closes
-- as before (config `care.booking_window`, untouched). One function says when a month closes, and the five that each worked it out ask it.
--
-- A parent who books a month that has begun owes it the day they book. It was due on the last day of the month before, which would read as
-- overdue at once and take the late fee (Rs 100 a day from the 4th, `care_late_fee_due`) for days before the booking was made.
--
-- Written to run twice: functions are replaced, and a row the school has set is left alone.
create or replace function internal.care_closes(p_tenant uuid, p_month date) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select (l.value ->> to_char(p_month, 'YYYY-MM'))::date from config l where l.tenant_id = p_tenant and l.key = 'care.late_close'),
    least((p_month - interval '1 month')::date + ((w.value ->> 'closes_on_day')::int - 1), p_month - 1))
  from config w where w.tenant_id = p_tenant and w.key = 'care.booking_window'
$$;
revoke all on function internal.care_closes(uuid, date) from public;

CREATE OR REPLACE FUNCTION public.care_book(p_tenant uuid, p_child uuid, p_campus uuid, p_month date, p_slots jsonb, p_actor text, p_office boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  win jsonb; pct numeric; monthly numeric; slabs numeric[]; prev numeric[]; k integer; k_old integer; due date; opens date; closes date; today date; month_end date; start_day date;
  fam uuid; plan uuid; bday date; age_months integer;
  r care_rate; old care_booking; live fee_charge;
  minutes integer := 0; hours numeric(5, 2); fee numeric(12, 2); made uuid; s jsonb; a time; b time;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a booking says who made it';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a booking is for a calendar month, named by its 1st';
  end if;
  month_end := (p_month + interval '1 month - 1 day')::date;
  select fc.family_id into fam from family_child fc join child c on c.id = fc.child_id and c.active
  where fc.child_id = p_child and fc.tenant_id = p_tenant;
  if fam is null then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;
  if not exists (select 1 from campus where id = p_campus and tenant_id = p_tenant) then
    raise exception 'not a campus of this school';
  end if;

  select value into win from config where tenant_id = p_tenant and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)';
  end if;
  opens := (p_month - interval '1 month')::date + ((win ->> 'opens_on_day')::int - 1);
  closes := internal.care_closes(p_tenant, p_month);
  if not p_office then
    today := internal.school_day(p_tenant, now());
    if today > closes then
      raise exception 'bookings for % closed on %; the office can change it', to_char(p_month, 'FMMonth YYYY'),
        to_char(closes, 'FMDD Mon');
    elsif today < opens then
      raise exception 'bookings for % open on %', to_char(p_month, 'FMMonth YYYY'), to_char(opens, 'FMDD Mon');
    end if;
  end if;

  -- the week: whole quarter hours inside opening hours, no two ranges of a day overlapping
  if jsonb_typeof(coalesce(p_slots, '[]')) <> 'array' then
    raise exception 'slots are a list';
  end if;
  -- the start date: the 1st, or the day a child starts part-way through the month (one date for the whole booking)
  if (select count(distinct coalesce((x ->> 'from_on')::date, p_month))
      from jsonb_array_elements(coalesce(p_slots, '[]')) x) > 1 then
    raise exception 'a booking has one start date';
  end if;
  start_day := coalesce((select (x ->> 'from_on')::date from jsonb_array_elements(coalesce(p_slots, '[]')) x
                         where x ? 'from_on' limit 1), p_month);
  for s in select * from jsonb_array_elements(coalesce(p_slots, '[]')) loop
    a := (s ->> 'starts_at')::time;
    b := (s ->> 'ends_at')::time;
    if (s ->> 'weekday')::int not between 1 and 5 then
      raise exception 'daycare is booked Monday to Friday';
    elsif a is null or b is null or b <= a then
      raise exception 'a time range ends after it starts';
    elsif a < (win ->> 'opens_at')::time or b > (win ->> 'closes_at')::time then
      raise exception 'daycare is open % to %', win ->> 'opens_at', win ->> 'closes_at';
    elsif (extract(epoch from a)::int / 60) % (win ->> 'step_minutes')::int <> 0
          or (extract(epoch from b)::int / 60) % (win ->> 'step_minutes')::int <> 0 then
      raise exception 'times are in % minute steps', win ->> 'step_minutes';
    elsif start_day not between p_month and month_end then
      raise exception 'a booking starts inside its month';
    elsif coalesce((s ->> 'to_on')::date, month_end) <> month_end then
      raise exception 'a booking runs to the month''s end: an early end is not decided';
    end if;
    minutes := minutes + (extract(epoch from b - a)::int / 60);
  end loop;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_slots, '[]')) with ordinality xs (x, i),
                  jsonb_array_elements(coalesce(p_slots, '[]')) with ordinality ys (y, j)
    where xs.i < ys.j and x ->> 'weekday' = y ->> 'weekday'
      and (x ->> 'starts_at')::time < (y ->> 'ends_at')::time and (y ->> 'starts_at')::time < (x ->> 'ends_at')::time
  ) then
    raise exception 'two time ranges of one day overlap';
  end if;

  select id into plan from fee_plan where tenant_id = p_tenant and p_month between starts_on and ends_on
  order by starts_on desc limit 1;
  if plan is null then
    raise exception 'no fee plan covers %: the office adds the school year first', to_char(p_month, 'FMMonth YYYY');
  end if;

  if minutes > 0 then
    -- the child's age in whole months on the day before the 1st: a birthday on the 1st has not yet moved the band, so
    -- a new rate applies from the month after the birthday month (ADR 0159 item 11). Read through the log.
    insert into access_log (tenant_id, actor, child_id, action) values (p_tenant, p_actor, p_child, 'read_birthday');
    select birthday into bday from pii.child where child_id = p_child;
    if bday is null then
      raise exception 'the child has no birthday on record, so no age band: the office adds it first';
    end if;
    age_months := (extract(year from age(p_month - 1, bday)) * 12 + extract(month from age(p_month - 1, bday)))::int;
    select * into r from care_rate
    where tenant_id = p_tenant and effective_from <= p_month and from_months <= age_months
      and (to_months is null or age_months < to_months)
    order by effective_from desc, from_months desc limit 1;
    if r.id is null then
      raise exception 'no daycare rate for a child of % months in %', age_months, to_char(p_month, 'FMMonth YYYY');
    end if;
    hours := minutes / 300.0;  -- the week's minutes / 60 / 5 (the booked slots only: never a club session)
    monthly := hours * r.rupees_per_daily_hour;
    -- a full day: exactly one range from opening to closing on each of the five weekdays
    if (select count(*) = 5 and count(distinct x ->> 'weekday') = 5
               and bool_and((x ->> 'starts_at')::time = (win ->> 'opens_at')::time
                            and (x ->> 'ends_at')::time = (win ->> 'closes_at')::time)
        from jsonb_array_elements(p_slots) x) then
      select (value ->> 'percent')::numeric into pct from config
      where tenant_id = p_tenant and key = 'care.full_day_discount';
      monthly := monthly * (1 - coalesce(pct, 0) / 100);
    end if;
  end if;

  select * into old from care_booking k where k.child_id = p_child and k.month = p_month
    and not exists (select 1 from care_booking n where n.supersedes = k.id)
  for update;
  -- nothing to cancel, unless last month's booking would be carried forward: declining it is a cancelled version (ADR 0173 item 4)
  if old.id is null and minutes = 0 and not exists (
    select 1 from care_booking k where k.child_id = p_child and k.month = (p_month - interval '1 month')::date
      and k.status = 'booked' and not exists (select 1 from care_booking n where n.supersedes = k.id)) then
    raise exception 'there is no booking to cancel';
  end if;
  if minutes > 0 then
    -- the slabs before the start date keep what the last version charged for them: its slab_fees, or (a version from
    -- before slabs) its fee spread equally over the slabs its own start covered; nothing for a first or cancelled one
    k := least(3, (extract(day from start_day)::int - 1) / 10 + 1);
    prev := array[0, 0, 0]::numeric[];
    if old.status = 'booked' then
      if old.slab_fees is not null then
        prev := old.slab_fees;
      else
        k_old := least(3, (extract(day from (select min(from_on) from care_booking_slot where booking_id = old.id))::int - 1) / 10 + 1);
        prev := array(select case when i >= k_old then old.fee / (4 - k_old) else 0 end from generate_series(1, 3) i);
      end if;
    end if;
    slabs := array(select case when i < k then prev[i] else monthly / 3 end from generate_series(1, 3) i);
    fee := round((select sum(v) from unnest(slabs) v), 0);
  end if;

  insert into care_booking (tenant_id, child_id, campus_id, month, version, supersedes, status, hours_a_day, care_rate_id,
                            rate, fee, slab_fees, by_office, recorded_by)
  values (p_tenant, p_child, p_campus, p_month, coalesce(old.version, 0) + 1, old.id,
          case when minutes > 0 then 'booked' else 'cancelled' end, hours, r.id, r.rupees_per_daily_hour, fee, slabs, p_office,
          p_actor)
  returning id into made;
  insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
  select p_tenant, made, (x ->> 'weekday')::int, (x ->> 'starts_at')::time, (x ->> 'ends_at')::time, start_day, month_end
  from jsonb_array_elements(coalesce(p_slots, '[]')) x;

  -- the live charge of the last version, reversed (fee_charge is append-only)
  select c.* into live from fee_charge c
  where c.care_booking_id = old.id and c.kind = 'service'
    and not exists (select 1 from fee_charge x where x.reverses = c.id);
  if live.id is not null then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,
                            recorded_by, care_booking_id, service_month)
    values (live.tenant_id, live.plan_id, live.family_id, live.child_id, 'reversal', 'Reversal: ' || live.label,
            -live.amount, live.due_on, live.id,
            case when minutes > 0 then 'Daycare booking changed' else 'Daycare booking cancelled' end, p_actor,
            old.id, p_month);
  end if;
  if minutes > 0 then
    due := case when start_day = p_month then p_month - 1 else start_day end;
    if not p_office then
      due := greatest(due, today);  -- booked by a parent after the month began (a later last day): due the day it is booked, never already late
    end if;
    if live.id is not null then
      due := least(live.due_on, due);  -- a change never makes money already due later
    end if;
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            care_booking_id, service_month)
    values (p_tenant, plan, fam, p_child, 'service', 'daycare', 'Daycare, ' || to_char(p_month, 'FMMonth YYYY'), fee,
            due, p_actor, made, p_month);
  end if;
  return made;
end $function$;

CREATE OR REPLACE FUNCTION public.club_place_set(p_tenant uuid, p_child uuid, p_club uuid, p_month date, p_join boolean, p_actor text, p_office boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  closes := internal.care_closes(p_tenant, p_month);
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
end $function$;

CREATE OR REPLACE FUNCTION pii.parent_care(p_parent uuid, p_month date)
 RETURNS TABLE(child_id uuid, opens_on date, closes_on date, open boolean, opens_at time without time zone, closes_at time without time zone, step_minutes integer, rate numeric, rate_from_months integer, rate_to_months integer, booking_id uuid, status text, campus_id uuid, hours_a_day numeric, fee numeric, slots jsonb, paid text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pii', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare me public.parent; win jsonb; today date; o date; c date;
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a month is named by its 1st';
  end if;
  select * into me from public.parent where id = p_parent;
  if me.id is null then
    return;
  end if;
  select value into win from public.config where tenant_id = me.tenant_id and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)';
  end if;
  today := internal.school_day(me.tenant_id, now());
  o := (p_month - interval '1 month')::date + ((win ->> 'opens_on_day')::int - 1);
  c := internal.care_closes(me.tenant_id, p_month);

  insert into public.access_log (tenant_id, actor, child_id, action)
  select me.tenant_id, 'parent ' || p_parent, fc.child_id, 'read_birthday'
  from public.family_child fc join public.child ch on ch.id = fc.child_id and ch.active
  where fc.family_id = me.family_id;

  return query
  with kids as (
    select fc.child_id,
           (extract(year from age(p_month - 1, pc.birthday)) * 12 + extract(month from age(p_month - 1, pc.birthday)))::int
             as months
    from public.family_child fc
    join public.child ch on ch.id = fc.child_id and ch.active
    left join pii.child pc on pc.child_id = fc.child_id
    where fc.family_id = me.family_id
  )
  select k.child_id, o, c, today between o and c, (win ->> 'opens_at')::time, (win ->> 'closes_at')::time,
         (win ->> 'step_minutes')::int, r.rupees_per_daily_hour, r.from_months, r.to_months,
         b.id, b.status, b.campus_id, b.hours_a_day, b.fee,
         (select coalesce(jsonb_agg(jsonb_build_object('weekday', s.weekday, 'starts_at', to_char(s.starts_at, 'HH24:MI'),
                                                       'ends_at', to_char(s.ends_at, 'HH24:MI'), 'from_on', s.from_on)
                                    order by s.weekday, s.starts_at), '[]'::jsonb)
          from public.care_booking_slot s where s.booking_id = b.id),
         case
           when line.id is null then null
           when (select l.left_to_pay from public.fee_lines_left('infinity', me.family_id) l where l.charge_id = line.id) <= 0 then 'paid'
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted' and coalesce(cl.covers, 'care') = 'care')
             then 'checking'
           else 'not_paid'
         end
  from kids k
  left join lateral (
    select cr.rupees_per_daily_hour, cr.from_months, cr.to_months from public.care_rate cr
    where cr.tenant_id = me.tenant_id and cr.effective_from <= p_month and k.months is not null
      and cr.from_months <= k.months and (cr.to_months is null or k.months < cr.to_months)
    order by cr.effective_from desc, cr.from_months desc limit 1
  ) r on true
  left join lateral (
    select bk.* from public.care_booking bk
    where bk.child_id = k.child_id and bk.month = p_month
      and not exists (select 1 from public.care_booking n where n.supersedes = bk.id)
  ) b on true
  left join lateral (
    select fc2.id, fc2.due_on, fc2.created_at from public.fee_charge fc2
    where fc2.care_booking_id = b.id and fc2.kind = 'service'
      and not exists (select 1 from public.fee_charge x where x.reverses = fc2.id)
  ) line on true
  order by k.child_id;
end $function$;

CREATE OR REPLACE FUNCTION pii.parent_care_status(p_parent uuid, p_month date)
 RETURNS TABLE(child_id uuid, grade text, open boolean, closes_on date, status text, campus text, hours_a_day numeric, fee numeric, paid text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pii', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare me public.parent; win jsonb; today date; o date; c date;
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a month is named by its 1st';
  end if;
  select * into me from public.parent where id = p_parent;
  if me.id is null then
    return;
  end if;
  select value into win from public.config where tenant_id = me.tenant_id and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)';
  end if;
  today := internal.school_day(me.tenant_id, now());
  o := (p_month - interval '1 month')::date + ((win ->> 'opens_on_day')::int - 1);
  c := internal.care_closes(me.tenant_id, p_month);

  return query
  with kids as (
    select fc.child_id, ch.band from public.family_child fc
    join public.child_now ch on ch.id = fc.child_id and ch.active
    where fc.family_id = me.family_id
  )
  select k.child_id, g.name, today between o and c, c, b.status, cp.name, b.hours_a_day, b.fee,
         case
           when line.id is null then null
           when (select l.left_to_pay from public.fee_lines_left('infinity', me.family_id) l where l.charge_id = line.id) <= 0 then 'paid'
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted' and coalesce(cl.covers, 'care') = 'care')
             then 'checking'
           else 'not_paid'
         end
  from kids k
  left join public.grade g on g.tenant_id = me.tenant_id and g.code = k.band
  left join lateral (
    select bk.* from public.care_booking bk
    where bk.child_id = k.child_id and bk.month = p_month
      and not exists (select 1 from public.care_booking n where n.supersedes = bk.id)
  ) b on true
  left join public.campus cp on cp.id = b.campus_id
  left join lateral (
    select fc2.id, fc2.due_on, fc2.created_at from public.fee_charge fc2
    where fc2.care_booking_id = b.id and fc2.kind = 'service'
      and not exists (select 1 from public.fee_charge x where x.reverses = fc2.id)
  ) line on true
  order by k.child_id;
end $function$;

CREATE OR REPLACE FUNCTION pii.parent_clubs(p_parent uuid)
 RETURNS TABLE(child_id uuid, club_id uuid, club text, min_age_months integer, monthly_fee numeric, sessions jsonb, join_month date, closes_on date, old_enough boolean, no_birthday boolean, is_full boolean, place_id uuid, from_month date, to_month date, last_charged date, stop_month date, suggested boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pii', 'public', 'pg_temp'
AS $function$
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
  -- the first month whose window has not closed: this month when the school gave it a later last day, else next month until its close,
  -- then the month after
  nxt := (date_trunc('month', today) + interval '1 month')::date;
  m := (nxt - interval '1 month')::date;
  c := internal.care_closes(me.tenant_id, m);
  if today > c then
    m := nxt;
    c := internal.care_closes(me.tenant_id, m);
  end if;
  if today > c then
    m := (nxt + interval '1 month')::date;
    c := internal.care_closes(me.tenant_id, m);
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
         case when p.id is not null and p.to_month is null then greatest(m, (p.from_month + interval '1 month')::date) end,
         p.id is null and exists (select 1 from public.club_place w where w.club_id = cl.id and w.child_id = k.child_id
                                    and w.from_month = m and w.to_month < w.from_month)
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
end $function$;

insert into config (tenant_id, key, value, description)
select t.id, 'care.late_close',
       case when exists (select 1 from config g where g.tenant_id = t.id and g.key = 'care.campus') then '{"2027-01": "2027-01-05"}'::jsonb else '{}'::jsonb end,
       'Daycare and clubs: months whose booking closes on a day of their own instead of `care.booking_window`''s, which may be after the month has begun: {"YYYY-MM": "YYYY-MM-DD"}. Empty: every month closes as usual.'
from tenant t
on conflict (tenant_id, key) do nothing;
