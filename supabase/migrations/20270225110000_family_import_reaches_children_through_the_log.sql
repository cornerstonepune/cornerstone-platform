-- The family import finds and adds children through two logged doors (ADR 0143, item 14). Live the engine runs as
-- `app_engine`, which has no rights on `pii.child` (20261021090000): a name is read or written only by a function that
-- writes who asked to `access_log`. Add-only: no table changes.

-- The active children of a school with this first and last name (spaces and case aside) and, when both are known, this
-- birthday. Each one found is logged as read.
create or replace function pii.match_child(p_tenant uuid, p_first_name text, p_last_name text, p_birthday date,
                                           p_actor text)
returns setof uuid
language plpgsql
security definer
set search_path = pii, public
as $$
begin
  return query
  with found as (
    select c.id
    from public.child c
    join pii.child p on p.child_id = c.id
    where c.tenant_id = p_tenant and c.active
      and lower(trim(p.first_name)) = lower(trim(p_first_name))
      and lower(trim(coalesce(p.last_name, ''))) = lower(trim(coalesce(p_last_name, '')))
      and (p.birthday is null or p_birthday is null or p.birthday = p_birthday)
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select p_tenant, p_actor, f.id, 'match_child' from found f
  )
  select f.id from found f order by f.id;
end $$;

-- A new child's name, for a `child` row the caller has just made. Logged as written.
create or replace function pii.add_child(p_child_id uuid, p_first_name text, p_last_name text, p_birthday date,
                                         p_actor text)
returns void
language plpgsql
security definer
set search_path = pii, public
as $$
begin
  insert into pii.child (tenant_id, child_id, first_name, last_name, birthday)
  select c.tenant_id, c.id, p_first_name, p_last_name, p_birthday from public.child c where c.id = p_child_id;
  if not found then
    raise exception 'no child %', p_child_id;
  end if;
  insert into public.access_log (tenant_id, actor, child_id, action)
  select c.tenant_id, p_actor, c.id, 'add_child' from public.child c where c.id = p_child_id;
end $$;

revoke execute on function pii.match_child(uuid, text, text, date, text) from public;
revoke execute on function pii.add_child(uuid, text, text, date, text) from public;
do $$
begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.match_child(uuid, text, text, date, text) to app_engine;
    grant execute on function pii.add_child(uuid, text, text, date, text) to app_engine;
  end if;
end $$;

select internal.apply_conventions();
