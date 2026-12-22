-- ADR 0284 (Nimish, 22 Dec 2026: "they shouldnt be considred as default bookings, unless prents confirm from their side", and the
-- parents "will see the default selection ... from their last month").
--
--   * a daycare version can be `proposed`: last month's week, shown to the parent already filled in. It has no hours, no rate, no fee
--     and no charge, so every reader of a booking (`status = 'booked'`) passes it by. The parent's Book writes the next version, booked.
--   * a club place that never started (`to_month` the month before `from_month`) is the same for a club: it covers no month, so nothing
--     charges or counts it; the parent's page says the child had that club, and Join makes a new place.
--   * no reply is no booking: `care_carry` (ADR 0173 item 4), which booked last month's hours on the 26th, goes.
--   * the January 2027 bookings and club places the office loaded go back to waiting for the parent, their charges reversed.
-- Written to run twice.

alter table care_booking drop constraint if exists care_booking_status_check;
alter table care_booking add constraint care_booking_status_check check (status in ('booked', 'cancelled', 'proposed'));
alter table club_place drop constraint if exists club_place_check;
alter table club_place add constraint club_place_check
  check (to_month is null or to_month >= (from_month - interval '1 month')::date);
comment on column club_place.to_month is
  'the last month of the place; null while open. The month before from_month: never started, waiting for the parent to join (ADR 0284)';

drop function if exists care_carry(uuid, date, text);

do $$
declare b record; made uuid; p record; whose text := 'migration 20270606090000: waits for the parent'; schools uuid[];
begin
  -- once for a school: a booking or a place the office makes later, on the parent's word, stands
  schools := array(select t.id from tenant t
    where not exists (select 1 from care_booking q where q.tenant_id = t.id and q.recorded_by = whose)
      and not exists (select 1 from club_place o where o.tenant_id = t.id and o.stopped_by = whose));
  for b in
    select k.* from care_booking k
    where k.month = date '2027-01-01' and k.status = 'booked' and k.by_office
      and not exists (select 1 from care_booking n where n.supersedes = k.id)
      and k.tenant_id = any(schools)
      -- a parent's own booking stands, also when the move to Neev has since written it again as the office
      and not exists (select 1 from care_booking q where q.child_id = k.child_id and q.month = k.month and not q.by_office)
    order by k.id
  loop
    insert into care_booking (tenant_id, child_id, campus_id, month, version, supersedes, status, by_office, recorded_by)
    values (b.tenant_id, b.child_id, b.campus_id, b.month, b.version + 1, b.id, 'proposed', true, whose)
    returning id into made;
    insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
    select tenant_id, made, weekday, starts_at, ends_at, b.month, to_on from care_booking_slot where booking_id = b.id;
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note, recorded_by,
                            care_booking_id, service_month)
    select c.tenant_id, c.plan_id, c.family_id, c.child_id, 'reversal', 'Reversal: ' || c.label, -c.amount, c.due_on, c.id,
           'Waits for the parent to book', whose, b.id, c.service_month
    from fee_charge c
    where c.care_booking_id = b.id and c.kind = 'service' and not exists (select 1 from fee_charge x where x.reverses = c.id);
  end loop;

  for p in
    select * from club_place q
    where q.from_month = date '2027-01-01' and q.to_month is null and q.joined_by not like 'parent %'
      and q.tenant_id = any(schools)
    order by q.id
  loop
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note, recorded_by,
                            club_place_id, service_month)
    select c.tenant_id, c.plan_id, c.family_id, c.child_id, 'reversal', 'Reversal: ' || c.label, -c.amount, c.due_on, c.id,
           'Waits for the parent to join', whose, p.id, c.service_month
    from fee_charge c
    where c.club_place_id = p.id and c.kind = 'service' and not exists (select 1 from fee_charge x where x.reverses = c.id);
    update club_place set to_month = (from_month - interval '1 month')::date, stopped_by = whose, updated_at = now() where id = p.id;
  end loop;
end $$;

-- The parent's clubs, with one more column: `suggested`, a club the child had last month and the parent has not joined for this one.
drop function if exists pii.parent_clubs(uuid);
CREATE OR REPLACE FUNCTION pii.parent_clubs(p_parent uuid)
 RETURNS TABLE(child_id uuid, club_id uuid, club text, min_age_months integer, monthly_fee numeric, sessions jsonb, join_month date, closes_on date, old_enough boolean, no_birthday boolean, is_full boolean, place_id uuid, from_month date, to_month date, last_charged date, stop_month date, suggested boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pii', 'public', 'pg_temp'
AS $$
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
end $$;
revoke all on function pii.parent_clubs(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_clubs(uuid) to app_web;
  end if;
end $$;

-- the office joins a club for a parent who said yes to it, as it books daycare
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function club_place_set(uuid, uuid, uuid, date, boolean, text, boolean) to app_web;
  end if;
end $$;

select internal.apply_conventions();
