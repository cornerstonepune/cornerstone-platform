-- ADR 0217 item 2, step 1: the staff list's classes and subjects are its grants (`staff_list`, 20270126110000); the engine
-- now reads and writes grants. `staff_add` stops clearing the old columns on a re-add, and the website loses the right to
-- write them. The columns are dropped by a later migration, once no running code names them.
create or replace function public.staff_add(p_slug text, p_email text, p_name text, p_role text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t uuid := (select id from tenant where slug = p_slug);
  e text := lower(btrim(p_email));
  had uuid;
  gone boolean;
begin
  select s.id, not s.active into had, gone from pii.staff p join staff s on s.id = p.staff_id
  where p.tenant_id = t and p.email = e;
  if had is not null and not gone then
    return false;
  end if;
  if had is null then
    insert into staff (tenant_id, campus_id, role_code)
    values (t, (select id from campus where tenant_id = t order by created_at limit 1), p_role) returning id into had;
    insert into pii.staff (tenant_id, staff_id, name, email) values (t, had, btrim(p_name), e);
  else
    update staff set active = true, role_code = p_role, created_at = clock_timestamp()
    where id = had;  -- put on the list again, last
    update pii.staff set name = btrim(p_name), password_hash = null, password_set_at = null where staff_id = had;
  end if;
  return true;
end $$;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    revoke update (classes, subjects) on staff from app_web;
  end if;
end $$;
