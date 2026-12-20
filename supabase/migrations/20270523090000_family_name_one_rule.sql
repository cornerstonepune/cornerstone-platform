-- One rule for a family's name (ADR 0271). Families and Fees named a family by the first parent's surname; the parent's Home
-- named it by the first child's. In 28 of 132 live families (20 Dec) the first parent (usually the mother) carries another
-- surname than the children, so the console said "Bampal family" where the parent read "Malviya family". The family is named
-- by its children's surname (the most common among its active children, then alphabetical), else by the first parent's.
-- Only a surname is returned: no child's own name leaves pii, so the read is not logged as a child read.

create or replace function pii.family_name(p_family uuid) returns text
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select coalesce(
    (select btrim(pc.last_name)
       from public.family_child fc
       join public.child c on c.id = fc.child_id and c.active
       join pii.child pc on pc.child_id = fc.child_id
      where fc.family_id = p_family and nullif(btrim(pc.last_name), '') is not null
      group by btrim(pc.last_name)
      order by count(*) desc, btrim(pc.last_name)
      limit 1),
    (select nullif(btrim(pp.last_name), '')
       from public.parent p join pii.parent pp on pp.parent_id = p.id
      where p.family_id = p_family
      order by p.created_at, p.id
      limit 1))
$$;

-- The signed-in parent's own family's name: the same rule, for the parent's pages.
create or replace function pii.parent_family_name(p_parent uuid) returns text
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select pii.family_name(p.family_id) from public.parent p where p.id = p_parent
$$;

revoke all on function pii.family_name(uuid), pii.parent_family_name(uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.family_name(uuid), pii.parent_family_name(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.family_name(uuid) to app_engine;
  end if;
end $$;
