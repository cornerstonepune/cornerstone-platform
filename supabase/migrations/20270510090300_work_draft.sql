-- Work: drafting a playbook from last year's files (ADR 0260). The engine refuses files and drafts that name a child, so no
-- child's name goes to the AI or into a playbook (CLAUDE.md: names live only in pii). This door gives the engine the words of
-- the school's children's names and nothing else, and logs the read.
create or replace function pii.child_name_words(p_tenant uuid) returns setof text
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  insert into public.access_log (tenant_id, actor, action) values (p_tenant, 'playbook draft', 'read_pii_child_names');
  return query
  select distinct w from pii.child c
  cross join lateral unnest(array[c.first_name, c.last_name]) w
  where c.tenant_id = p_tenant and w is not null and length(btrim(w)) > 1;
end $$;

revoke all on function pii.child_name_words(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.child_name_words(uuid) to app_engine;
  end if;
end $$;
