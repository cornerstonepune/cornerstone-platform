-- ADR 0338: daycare, clubs and the bus on one list. Two things the list needs of the database; no table, no stored row.
--   1 the late fee of a daycare month is pressed on the family's own page, which shows the figure first. The website so far read it only inside the engine's
--     month; now it asks the one rule itself (`care_late_fee_due`, ADR 0174: read only, it charges nothing).
--   2 a reminder to the families "not booked yet" reached only January's, which were written as waiting when the office loaded them (ADR 0284). From February
--     on, a child who waits is one with a week last month and nothing said about this one, as the list and the parent's page already say: the reminder now
--     says the same. `internal.message_audience` changes by that one line.
-- Written to run twice.
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function care_late_fee_due(uuid, uuid, date) to app_web;
  end if;
end $$;

create or replace function internal.message_audience(p_tenant uuid, p_audience jsonb)
returns table (parent_id uuid, family_id uuid, has_email boolean, has_phone boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with a as (
    select coalesce(array(select jsonb_array_elements_text(p_audience -> 'grades')), '{}') as grades,
           coalesce(array(select jsonb_array_elements_text(p_audience -> 'campuses'))::uuid[], '{}') as campuses,
           coalesce(array(select jsonb_array_elements_text(p_audience -> 'classes'))::uuid[], '{}') as classes,
           p_audience ->> 'fees' as fees,
           p_audience ->> 'care' as care,
           coalesce(p_audience ->> 'care_waits', '') = 'true' as care_waits,
           coalesce(p_audience ->> 'email_parents', 'both') as email_parents,
           coalesce(p_audience ->> 'whatsapp_parents', 'one') as whatsapp_parents,
           internal.school_day(p_tenant, now()) as today
  ), fam as (
    select distinct fc.family_id
    from a, family_child fc
    join child_now c on c.id = fc.child_id and c.active and c.tenant_id = p_tenant
    left join child_grade g on g.child_id = c.id
    where fc.tenant_id = p_tenant
      and (cardinality(a.grades) = 0 or c.band = any (a.grades))
      and (cardinality(a.campuses) = 0 or g.campus_id = any (a.campuses))
      and (cardinality(a.classes) = 0 or c.class_id = any (a.classes))
      and (a.care is null or a.care_waits or exists (
        select from care_booking b where b.child_id = c.id and to_char(b.month, 'YYYY-MM') = a.care and b.status <> 'cancelled'
           and not exists (select from care_booking n where n.supersedes = b.id)))
      and (not a.care_waits or exists (
        select from care_booking b where b.child_id = c.id and to_char(b.month, 'YYYY-MM') = a.care and b.status = 'proposed'
           and not exists (select from care_booking n where n.supersedes = b.id))
        -- last month's week, nothing said yet about this one
        or exists (
        select from care_booking b where b.child_id = c.id and to_char(b.month + interval '1 month', 'YYYY-MM') = a.care and b.status = 'booked'
           and not exists (select from care_booking n where n.supersedes = b.id)
           and not exists (select from care_booking t where t.child_id = b.child_id and to_char(t.month, 'YYYY-MM') = a.care))
        or exists (
        select from club_place p join club k on k.id = p.club_id and k.active
        where p.child_id = c.id and to_char(p.from_month, 'YYYY-MM') = a.care and p.to_month < p.from_month
          and not exists (select from club_place o where o.club_id = p.club_id and o.child_id = p.child_id
                            and o.from_month <= p.from_month and (o.to_month is null or o.to_month >= p.from_month))))
  ), kept as (
    select f.family_id from fam f, a
    where a.fees is null
       or (a.fees = 'overdue') = exists (select from fee_due_step s where s.family_id = f.family_id
                                         and s.due_on <= a.today and s.amount > s.paid)
  ), par as (
    select p.id as parent_id, p.family_id,
           nullif(btrim(pp.email), '') is not null as has_email,
           nullif(btrim(pp.phone), '') is not null as has_phone,
           row_number() over (partition by p.family_id order by (nullif(btrim(pp.email), '') is not null) desc, p.created_at, p.id) as ne,
           row_number() over (partition by p.family_id order by (nullif(btrim(pp.phone), '') is not null) desc, p.created_at, p.id) as np
    from kept k join parent p on p.family_id = k.family_id and p.tenant_id = p_tenant
    join pii.parent pp on pp.parent_id = p.id
  )
  select x.* from (
    select par.parent_id, par.family_id,
           par.has_email and (a.email_parents <> 'one' or par.ne = 1) as has_email,
           par.has_phone and (a.whatsapp_parents <> 'one' or par.np = 1) as has_phone
    from par, a) x
  where x.has_email or x.has_phone or not exists (select from par p2 where p2.family_id = x.family_id and (p2.has_email or p2.has_phone))
$$;

revoke all on function internal.message_audience(uuid, jsonb) from public;
