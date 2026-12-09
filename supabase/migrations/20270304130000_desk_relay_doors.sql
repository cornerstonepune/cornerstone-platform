-- The relay reads a child's name only for a request it is posting (ADR 0164 item 4).
--
-- `pii.requests_to_relay` returned every waiting request with its child's name and logged each child on every run, so a
-- parent with no Chatwoot chat yet was logged every minute the relay ran. Two doors replace it for the relay:
--   * `pii.relay_waiting(tenant, since)`: the requests still to post, oldest first, with the parent's phone only: no
--     child, no name, nothing logged.
--   * `pii.relay_request(tenant, request)`: one of the school's requests' note fields (kind, words, days, the child's
--     first name, the grade and section of the child's class today); nothing for another school's request; logging the child named (`relay_request`, actor 'desk relay'). The relay
--     calls it only once the parent's chat is found.
-- `pii.requests_to_relay` stays (no caller left but its tests) but app_engine loses execute on it (ADR 0164 item 12).
-- Otherwise additive. Written to run twice.

create or replace function pii.relay_waiting(p_tenant uuid, p_since timestamptz)
returns table (id uuid, phone text)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select r.id, pp.phone
  from pii.parent_request r
  join pii.parent pp on pp.parent_id = r.parent_id
  where r.tenant_id = p_tenant and r.channel = 'page' and r.created_at >= p_since
    and not exists (select 1 from public.parent_request_chat x where x.request_id = r.id)
  order by r.created_at, r.id
$$;

drop function if exists pii.relay_request(uuid);  -- an earlier draft of this file took no school; never on live

create or replace function pii.relay_request(p_tenant uuid, p_request uuid)
returns table (id uuid, kind text, body text, absent_from date, absent_to date, child_first_name text,
               grade_code text, section text)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  insert into public.access_log (tenant_id, actor, child_id, action)
  select r.tenant_id, 'desk relay', r.child_id, 'relay_request'
  from pii.parent_request r where r.tenant_id = p_tenant and r.id = p_request and r.child_id is not null;
  return query
  select r.id, r.kind, r.body, r.absent_from, r.absent_to, pc.first_name, sc.grade_code, sc.section
  from pii.parent_request r
  left join pii.child pc on pc.child_id = r.child_id
  left join public.enrolment e on e.child_id = r.child_id
    and e.from_date <= internal.school_day(r.tenant_id, now())
    and (e.to_date is null or e.to_date > internal.school_day(r.tenant_id, now()))
  left join public.school_class sc on sc.id = e.class_id
  where r.tenant_id = p_tenant and r.id = p_request;
end $$;

revoke all on function pii.relay_waiting(uuid, timestamptz), pii.relay_request(uuid, uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.relay_waiting(uuid, timestamptz), pii.relay_request(uuid, uuid) to app_engine;
    revoke execute on function pii.requests_to_relay(uuid, timestamptz) from app_engine;
  end if;
end $$;
