-- ADR 0248 item 1: the office adds a child's missing birthday from the family page. Without one, a child has no age band,
-- so no daycare rate: the parent's booking was refused (17 Dec: 11 children on the roll had none). The class-list import
-- was the only way in. The door fills a MISSING birthday only: a birthday already on record is corrected through the
-- records process, never by a press on a page. Who added it is kept on the row.

alter table pii.child add column if not exists birthday_by text;
comment on column pii.child.birthday_by is
  'who added the birthday through pii.office_add_birthday (staff email); null when it came with the class list or admission';

-- → true when the birthday was added. Refuses: not a child of this school, a birthday already on record, a date that is not
-- an age a child at this school can be (under 0 or over 18), no actor.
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

-- Whether a child of this school has a birthday on record: the family page shows "Add birthday" only where one is missing.
-- Says yes or no, never the date.
create or replace function pii.child_birthday_known(p_tenant uuid, p_child uuid) returns boolean
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select exists (select 1 from pii.child c where c.tenant_id = p_tenant and c.child_id = p_child and c.birthday is not null)
$$;

revoke all on function pii.office_add_birthday(uuid, uuid, date, text) from public;
revoke all on function pii.child_birthday_known(uuid, uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.office_add_birthday(uuid, uuid, date, text) to app_web;
    grant execute on function pii.child_birthday_known(uuid, uuid) to app_web;
  end if;
end $$;
