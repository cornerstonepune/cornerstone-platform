-- The Families search finds children by name without reading every child's name (ADR 0143 item 18; review of PR 1040, issue #1041).
-- The website (`app_web`) reaches a child's name only through `pii.read_child`, which logs a read. A search that read
-- every child's name to compare it would log reads of names the office never saw. This door compares inside the
-- database and logs only the children it finds; the page then reads names only for the families it shows. Add-only.

-- The children in a family of this school whose "first last" name holds `p_q` (case aside). Each one found is logged.
create or replace function pii.find_children(p_tenant uuid, p_q text, p_actor text)
returns setof uuid
language plpgsql
security definer
set search_path = pii, public
as $$
begin
  return query
  with found as (
    select fc.child_id as id
    from public.family_child fc
    join pii.child p on p.child_id = fc.child_id
    where fc.tenant_id = p_tenant and btrim(coalesce(p_q, '')) <> ''
      and strpos(lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), lower(btrim(p_q))) > 0
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select p_tenant, p_actor, f.id, 'find_child' from found f
  )
  select f.id from found f order by f.id;
end $$;

revoke execute on function pii.find_children(uuid, text, text) from public;
do $$
begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.find_children(uuid, text, text) to app_web;
  end if;
end $$;

select internal.apply_conventions();
