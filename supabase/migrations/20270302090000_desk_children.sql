-- School-OS slice F3, the parent desk: the child's first name beside the parent on the educators' tickets page
-- (SO-class-desk, ADR 0150 item 7; drawing section E2, approved by Nimish 7 Dec 2026).
--
--   * `pii.desk_children(tenant, phone, classes)`: for the engine's desk inbox, the first names of the active children
--     of the family (or families) of the parent whose ten-digit phone is `phone`, whose class today is one of
--     `classes`. First names and class ids only: never a last name, a parent's name or a phone. A child in no class
--     today, or in a class not passed, is not named; an empty or null `classes` names nobody. Each child named is
--     logged to `access_log` (actor 'desk inbox', action 'desk_child'), as `pii.requests_to_relay` logs the relay's.
--     The engine has no grant on `pii.child` (names go only through logged functions): this is its one door for this.
--     The website gets no grant: it never holds a parent's phone (ADR 0147 item 15).
--
-- ADDITIVE ONLY: one new function and its grant. Written to run twice.

create or replace function pii.desk_children(p_tenant uuid, p_phone text, p_class uuid[])
returns table (first_name text, class_id uuid)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  if p_phone is null or p_phone !~ '^[0-9]{10}$' or p_class is null or cardinality(p_class) = 0 then
    return;
  end if;
  return query
  with named as (
    select distinct on (c.id) c.id as child_id, e.class_id  -- one row per child, even with two current enrolments
    from pii.parent pp
    join public.parent p on p.id = pp.parent_id and p.tenant_id = p_tenant
    join public.family_child fc on fc.family_id = p.family_id
    join public.child c on c.id = fc.child_id and c.active and c.tenant_id = p_tenant
    join public.enrolment e on e.child_id = c.id
      and e.from_date <= internal.school_day(p_tenant, now())
      and (e.to_date is null or e.to_date > internal.school_day(p_tenant, now()))
    where pp.tenant_id = p_tenant and pp.phone = p_phone and e.class_id = any (p_class)
    order by c.id, e.from_date desc
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select p_tenant, 'desk inbox', n.child_id, 'desk_child' from named n
  )
  select pc.first_name, n.class_id
  from named n
  join pii.child pc on pc.child_id = n.child_id
  order by pc.first_name, n.child_id;
end $$;

revoke all on function pii.desk_children(uuid, text, uuid[]) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.desk_children(uuid, text, uuid[]) to app_engine;
  end if;
end $$;
