-- ADR 0173: daycare follows the school's payment policy. 10-day slabs replace the half-month rule, a full day takes 5%
-- off, a line is due on the last day of the month before, and `care_carry` books last month's week again for a child
-- whose parent has not replied. Settings: config `care.full_day_discount` (a new school copies the first school's
-- config, so no trigger is added). care_booking stays append-only: older versions have a null slab_fees.

alter table care_booking add column if not exists slab_fees numeric(12, 4)[]
  check (slab_fees is null or array_length(slab_fees, 1) = 3);

insert into config (tenant_id, key, value, description)
select t.id, 'care.full_day_discount', '{"percent": 5}',
  'Daycare (ADR 0173): percent off a month whose week is one range from opening to closing on every weekday (Daycare Process & Payment Policy).'
from tenant t
on conflict (tenant_id, key) do nothing;

-- Books, changes or cancels (p_slots = []) one child's daycare for one month: a new version of the booking, the live
-- charge reversed and the new fee charged. p_slots: [{"weekday": 1-5, "starts_at": "13:30", "ends_at": "17:30"}, ...],
-- each to the month's end; a slot may say "from_on" (the start date, the same on every slot; default the 1st) for a
-- child who starts or changes part-way through the month (ADR 0173 item 1: 10-day slabs 1-10, 11-20, 21-end; the new
-- week costs its monthly fee / 3 a slab from the start date's slab, earlier slabs keep what the last version charged;
-- the unrounded amounts are the version's slab_fees, the fee their sum rounded once). A week that is one range from
-- opening to closing on every weekday takes the config care.full_day_discount off (item 2). A line is due on the last
-- day of the month before, or on its start date when that is later; a change keeps the earlier of the old line's due
-- date and that (item 3). A parent's call (p_office false) is
-- refused outside the booking window. → the version's id.
create or replace function care_book(p_tenant uuid, p_child uuid, p_campus uuid, p_month date, p_slots jsonb,
                                     p_actor text, p_office boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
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
  closes := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);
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
    if live.id is not null then
      due := least(live.due_on, due);  -- a change never makes money already due later
    end if;
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            care_booking_id, service_month)
    values (p_tenant, plan, fam, p_child, 'service', 'daycare', 'Daycare, ' || to_char(p_month, 'FMMonth YYYY'), fee,
            due, p_actor, made, p_month);
  end if;
  return made;
end $$;
revoke execute on function care_book(uuid, uuid, uuid, date, jsonb, text, boolean) from public;

-- No reply means the same hours (ADR 0173 item 4): every active child with a standing 'booked' version for the month
-- before and no version at all for p_month is booked for p_month, as the office, with the same campus and week from the
-- 1st. A cancelled version for p_month counts as a reply. Idempotent. A child who cannot be booked is skipped with a
-- warning (child id only). p_month must be a 1st. -> how many were booked.
create or replace function care_carry(p_tenant uuid, p_month date, p_actor text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare b care_booking; done integer := 0;
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a month is named by its 1st';
  end if;
  for b in
    select k.* from care_booking k join child c on c.id = k.child_id and c.active
    where k.tenant_id = p_tenant and k.month = (p_month - interval '1 month')::date and k.status = 'booked'
      and not exists (select 1 from care_booking n where n.supersedes = k.id)
      and not exists (select 1 from care_booking x where x.child_id = k.child_id and x.month = p_month)
    order by k.child_id
  loop
    -- a reply that arrived while the run was going is a reply: skip silently
    if exists (select 1 from care_booking x where x.child_id = b.child_id and x.month = p_month) then
      continue;
    end if;
    begin
      perform care_book(p_tenant, b.child_id, b.campus_id, p_month,
        (select jsonb_agg(jsonb_build_object('weekday', s.weekday, 'starts_at', s.starts_at, 'ends_at', s.ends_at)
                          order by s.weekday, s.starts_at)
         from care_booking_slot s where s.booking_id = b.id), p_actor, true);
      done := done + 1;
    exception
      when sqlstate '40001' or sqlstate '40P01' or sqlstate '55P03' then raise;  -- lock or serialization trouble stops the run
      when others then
      raise warning 'care_carry skipped child %: %', b.child_id, sqlerrm;  -- one child never stops the others; no name
    end;
  end loop;
  return done;
end $$;
revoke execute on function care_carry(uuid, date, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function care_carry(uuid, date, text) to app_engine;
  end if;
end $$;
