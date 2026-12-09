-- ADR 0174 item 1: the daycare late fee. Grace till the 3rd; then `care.late_fee_per_day` (config, Rs 100) a day from
-- the 4th to the 10th at most. A press by the office charges what is due; the database computes it, here, once:
-- `care_late_fee_due` (read only; the engine's desk read calls it) and `care_late_fee` (the press: charges it).
--   * only the live, booked version's daycare line, and only when that line is due the day before its month (a whole
--     month); a mid-month start never takes a late fee; a cancelled or superseded version is refused.
--   * a late day is a day, the 4th to the earliest of the press day and the 10th, on which the line was not yet paid
--     (a payment dated that day pays it): payments clear the oldest charge first (`fee_due_steps`, ADR 0161).
--   * days already charged for the child's month are not charged again (a late fee the office reversed stays waived).

-- a late fee names the booking and month it is for, as a service line does
alter table fee_charge drop constraint if exists fee_charge_service_source_check;
alter table fee_charge add constraint fee_charge_service_source_check
  check ((care_booking_id is null and club_place_id is null)
         or (kind in ('service', 'reversal', 'late_fee') and service_month is not null
             and (care_booking_id is null or club_place_id is null))) not valid;
alter table fee_charge validate constraint fee_charge_service_source_check;

update config set description = 'Daycare: rupees a day from the 4th to the 10th while the month''s line is unpaid (ADR 0174); charged by the office''s press.'
where key = 'care.late_fee_per_day';

-- Read only: the rupees a press on p_on would charge now; raises for a booking that is not the standing, booked one.
create or replace function care_late_fee_due(p_tenant uuid, p_booking uuid, p_on date) returns numeric
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b care_booking; line fee_charge; rate numeric; late integer; charged numeric;
begin
  if p_on is null then
    raise exception 'a late fee is worked out for a day';
  end if;
  select * into b from care_booking where id = p_booking and tenant_id = p_tenant;
  if b.id is null then
    raise exception 'not a booking of this school';
  elsif b.status <> 'booked' or exists (select 1 from care_booking n where n.supersedes = b.id) then
    raise exception 'a late fee is for the booking that stands, not a cancelled or changed one';
  end if;
  select c.* into line from fee_charge c
  where c.care_booking_id = b.id and c.kind = 'service' and not exists (select 1 from fee_charge x where x.reverses = c.id);
  if line.id is null or line.due_on <> b.month - 1 then
    return 0;
  end if;
  select (value #>> '{}')::numeric into rate from config where tenant_id = p_tenant and key = 'care.late_fee_per_day';
  if coalesce(rate, 0) <= 0 then
    return 0;
  end if;
  select count(*) into late from generate_series(b.month + 3, least(p_on, b.month + 9), interval '1 day') d
  where exists (select 1 from fee_due_steps(d::date, line.family_id) s
                where s.plan_id = line.plan_id and s.due_on = line.due_on and s.paid < s.amount);
  select coalesce(sum(amount), 0) into charged from fee_charge
  where tenant_id = p_tenant and child_id = b.child_id and service_month = b.month and kind = 'late_fee';
  return greatest(0, late * rate - charged);
end $$;
revoke execute on function care_late_fee_due(uuid, uuid, date) from public;

-- The press: charges `care_late_fee_due` as ONE fee_charge (kind late_fee, due p_on). → the rupees charged (0 = none).
create or replace function care_late_fee(p_tenant uuid, p_booking uuid, p_on date, p_actor text) returns numeric
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b care_booking; line fee_charge; due numeric; rate numeric; n integer;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a late fee says who charged it';
  end if;
  perform pg_advisory_xact_lock(hashtext('care_late_fee'), hashtext(p_booking::text));
  due := care_late_fee_due(p_tenant, p_booking, p_on);
  if due <= 0 then
    return 0;
  end if;
  select * into b from care_booking where id = p_booking;
  select c.* into line from fee_charge c
  where c.care_booking_id = b.id and c.kind = 'service' and not exists (select 1 from fee_charge x where x.reverses = c.id);
  select (value #>> '{}')::numeric into rate from config where tenant_id = p_tenant and key = 'care.late_fee_per_day';
  n := round(due / rate);
  insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, note, recorded_by,
                          care_booking_id, service_month)
  values (p_tenant, line.plan_id, line.family_id, b.child_id, 'late_fee',
          'Late fee, ' || to_char(b.month, 'FMMonth YYYY'), due, p_on,
          'Late fee: ' || n || case when n = 1 then ' day' else ' days' end || ' after the 3rd', p_actor, b.id, b.month);
  return due;
end $$;
revoke execute on function care_late_fee(uuid, uuid, date, text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function care_late_fee(uuid, uuid, date, text), care_late_fee_due(uuid, uuid, date) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function care_late_fee(uuid, uuid, date, text) to app_web;
  end if;
end $$;
