-- The parent's read door into daycare (SO-care, ticket #1135; ADR 0159 items 3, 6, 7).
--
-- `care_booking`, `care_booking_slot`, `fee_charge` and `pii.payment_claim` are the family record's kind (staff): the
-- site, signed in as a parent, reads none of them directly (apps/web/app/parent/data.ts). This door gives a parent,
-- for one calendar month, one row per active child of their own family, and nothing about any other family:
--   * the booking window for that month as `care_book` reads it (config `care.booking_window`: opens on the 1st, closes
--     on the 25th of the month before; opening hours; the step) and whether it is open on the school's today;
--   * the rate row for the child's age in that month, as `care_book` picks it (age in whole months on the day before
--     the 1st, ADR 0159 item 11), so the page can show the fee as the parent types; null without a birthday;
--   * the live version of the month's booking (status, campus, hours a day, fee, its week of slots), or nulls;
--   * the live daycare line's state, worked out and never stored (item 6): `paid` when the family's payments cover every
--     charge up to and including it, oldest due first; else `checking` while a payment claim of the family waits for
--     the office; else `not_paid`. Null when there is no live line (no booking, or cancelled).
-- Each call logs the birthday read against the parent, as `care_book` does. It writes nothing else.
create or replace function pii.parent_care(p_parent uuid, p_month date)
returns table (child_id uuid, opens_on date, closes_on date, open boolean, opens_at time, closes_at time,
               step_minutes integer, rate numeric, rate_from_months integer, rate_to_months integer, booking_id uuid,
               status text, campus_id uuid, hours_a_day numeric, fee numeric, slots jsonb, paid text)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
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
  c := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);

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
  ), paid as (
    select coalesce(sum(p.amount), 0) as total from public.fee_payment p where p.family_id = me.family_id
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
           when (select sum(x.amount) from public.fee_charge x
                 where x.family_id = me.family_id and (x.due_on, x.created_at, x.id) <= (line.due_on, line.created_at, line.id)
                   -- a reversal and the line it reverses net to zero; leaving both out stops uuid order deciding ties
                   and x.reverses is null
                   and not exists (select 1 from public.fee_charge y where y.reverses = x.id))
                <= (select total from paid) then 'paid'
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted')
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
end $$;

revoke all on function pii.parent_care(uuid, date) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_care(uuid, date) to app_web;
  end if;
end $$;
