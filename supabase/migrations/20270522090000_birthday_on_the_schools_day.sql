-- The office's Add birthday door (ADR 0248 item 1) judged "not born yet" and "over 18" by the database server's date (UTC),
-- not the school's: between midnight and 05:30 in Pune the server is still on yesterday. Every school date comes from
-- internal.school_day (CP-24, tests/test_one_clock.py). Same function, same refusals; only the day it measures from changes.
-- Found by the 20 Dec 2026 functional audit (nightly test_no_migration_after_the_audit_reads_the_servers_date).

create or replace function pii.office_add_birthday(p_tenant uuid, p_child uuid, p_birthday date, p_actor text) returns boolean
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
declare had date; found boolean;
begin
  if coalesce(btrim(p_actor), '') = '' then
    raise exception 'a birthday added by the office names who added it';
  end if;
  if p_birthday is null or p_birthday > internal.school_day(p_tenant, now())
     or p_birthday < internal.school_day(p_tenant, now()) - interval '18 years' then
    raise exception 'that birthday is not an age a child at this school can be' using errcode = '22008';
  end if;
  select true, c.birthday into found, had from pii.child c where c.tenant_id = p_tenant and c.child_id = p_child for update;
  if found is null then
    raise exception 'not a child of this school' using errcode = '42501';
  end if;
  if had is not null then
    raise exception 'this child already has a birthday on record' using errcode = '23505';
  end if;
  update pii.child set birthday = p_birthday, birthday_by = btrim(p_actor)
  where tenant_id = p_tenant and child_id = p_child;
  return true;
end $$;
