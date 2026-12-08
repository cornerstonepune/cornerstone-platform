-- The weekdays of a month's live booking, for the parent home's week strip (ADR 0180, ticket #1239).
--
-- `pii.parent_care_status` (20270306110000) is the home page's light door and gives no week; `pii.parent_care` gives it
-- but reads and logs every child's birthday, which the home must never do (holdout u166 b). The slot table is the
-- office's (`staff` reach), so a parent session reads none of it directly. This door gives only the weekdays (1 = Monday)
-- of the live version of each active child's booking for the month, for the parent's own family: no times, no money,
-- no birthday, no log, no write.
create or replace function pii.parent_care_days(p_parent uuid, p_month date)
returns table (child_id uuid, days integer[])
language plpgsql stable security definer set search_path = pii, public, pg_temp as $$
#variable_conflict use_column
declare me public.parent;
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a month is named by its 1st';
  end if;
  select * into me from public.parent where id = p_parent;
  if me.id is null then
    return;
  end if;
  return query
  select fc.child_id,
         (select coalesce(array_agg(distinct s.weekday order by s.weekday), '{}')
          from public.care_booking_slot s where s.booking_id = b.id)
  from public.family_child fc
  join public.child ch on ch.id = fc.child_id and ch.active
  join public.care_booking b on b.child_id = fc.child_id and b.month = p_month and b.status = 'booked'
    and not exists (select 1 from public.care_booking n where n.supersedes = b.id)
  where fc.family_id = me.family_id
  order by fc.child_id;
end $$;

revoke all on function pii.parent_care_days(uuid, date) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_care_days(uuid, date) to app_web;
  end if;
end $$;
