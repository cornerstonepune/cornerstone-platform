-- The parent home's light read of daycare (SO-care frames 1–3, ticket #1162; ADR 0159 items 3, 6).
--
-- `pii.parent_care(parent, month)` (20270305090000) is the booking page's door: it reads each child's birthday for the
-- rate and logs that read to `access_log` for every active child on every call. The home page needs none of that: per
-- child only its class, whether the month's window is open, and the month's live booking and its paid state. This door
-- gives exactly that, one row per active child of the parent's own family and nothing about any other family, and it
-- reads no birthday, logs nothing and writes nothing:
--   * `grade`: the name of the child's band (grade.name), or null for a daycare-only child (no band, ADR 0159 open item 7);
--   * `open` / `closes_on`: the month's booking window as `care_book` and `pii.parent_care` read it (config
--     `care.booking_window`), on the school's today;
--   * `status`, `campus`, `hours_a_day`, `fee`: the live version of the month's booking (campus by its name), or nulls;
--   * `paid`: the live daycare line's state, the same rule as `pii.parent_care` (worked out, never stored, item 6): `paid`
--     when the family's payments cover every charge up to and including it, oldest due first (a reversal and the line it
--     reverses left out); else `checking` while a payment claim of the family waits for the office; else `not_paid`.
--     Null when there is no live line (no booking, or cancelled).
create or replace function pii.parent_care_status(p_parent uuid, p_month date)
returns table (child_id uuid, grade text, open boolean, closes_on date, status text, campus text, hours_a_day numeric,
               fee numeric, paid text)
language plpgsql stable security definer set search_path = pii, public, pg_temp as $$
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

  return query
  with kids as (
    select fc.child_id, ch.band from public.family_child fc
    join public.child ch on ch.id = fc.child_id and ch.active
    where fc.family_id = me.family_id
  ), paid as (
    select coalesce(sum(p.amount), 0) as total from public.fee_payment p where p.family_id = me.family_id
  )
  select k.child_id, g.name, today between o and c, c, b.status, cp.name, b.hours_a_day, b.fee,
         case
           when line.id is null then null
           when (select sum(x.amount) from public.fee_charge x
                 where x.family_id = me.family_id and (x.due_on, x.created_at, x.id) <= (line.due_on, line.created_at, line.id)
                   and x.reverses is null
                   and not exists (select 1 from public.fee_charge y where y.reverses = x.id))
                <= (select total from paid) then 'paid'
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted')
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
end $$;

revoke all on function pii.parent_care_status(uuid, date) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_care_status(uuid, date) to app_web;
  end if;
end $$;
