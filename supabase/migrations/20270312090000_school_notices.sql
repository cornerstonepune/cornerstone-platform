-- School notices (ADR 0193, SO-parent-console): the school tells parents about events, holidays and news in one place.
--
--   * `school_notice`: a title, a few words, an optional day (an event; none = news), the last day it shows, the grades it is
--     for (none = the whole school). Written once; the only change is a withdraw. Never deleted.
--   * `notice_publish` / `notice_withdraw` / `notice_families`: the one door that writes a notice, the one that withdraws it,
--     and the count of families a notice would reach (the confirm step). Each is for a person holding the right `notices`.
--   * `pii.parent_notices(parent)`: the parent's only read: their children's current grades and the whole school, not
--     withdrawn, not past `until_date`; events first by day, then news newest first.
--   * The right `notices` (ADR 0174): in the vocabulary, and given to the Owner, Head, Coordinator and Office roles (a role
--     whose rights were ever saved on Roles and access keeps what was saved). Nothing is sent on WhatsApp.
--
-- ADDITIVE ONLY: one table, its guard, four doors, a right. Written to run twice.

create table if not exists school_notice (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenant(id) on delete cascade,
  title        text not null check (btrim(title) <> '' and length(title) <= 80),
  body         text not null check (btrim(body) <> '' and length(body) <= 600),
  on_date      date,
  until_date   date not null,
  grades       text[] check (grades is null or cardinality(grades) > 0),
  published_at timestamptz not null default now(),
  published_by uuid not null references staff(id),
  withdrawn_at timestamptz,
  withdrawn_by uuid references staff(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (on_date is null or until_date >= on_date),
  check ((withdrawn_at is null) = (withdrawn_by is null))
);
create index if not exists school_notice_live_idx on school_notice (tenant_id, until_date) where withdrawn_at is null;
comment on table school_notice is 'What the school tells parents (ADR 0193). Written once; the only change is a withdraw (who and when). Never deleted. grades null = the whole school.';

-- The last day a notice shows when none is given: its event's day, else 30 days after it is published. And the only change a
-- notice ever has: being withdrawn, once.
create or replace function internal.school_notice_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a notice is never deleted: withdraw it';
  elsif tg_op = 'INSERT' then
    new.until_date := coalesce(new.until_date, new.on_date, internal.school_day(new.tenant_id, new.published_at) + 30);
    if new.withdrawn_at is not null then
      raise exception 'a notice is withdrawn after it is published';
    end if;
    return new;
  end if;
  if old.withdrawn_at is not null or new.withdrawn_at is null or new.withdrawn_by is null
     or (to_jsonb(new) - 'withdrawn_at' - 'withdrawn_by' - 'updated_at') <> (to_jsonb(old) - 'withdrawn_at' - 'withdrawn_by' - 'updated_at') then
    raise exception 'a notice is never changed: it is only withdrawn, once';
  end if;
  return new;
end $$;

drop trigger if exists school_notice_a_guard on school_notice;
create trigger school_notice_a_guard before insert or update or delete on school_notice
  for each row execute function internal.school_notice_guard();
drop trigger if exists school_notice_no_truncate on school_notice;
create trigger school_notice_no_truncate before truncate on school_notice
  for each statement execute function internal.forbid_change();

-- Publishes a notice, as the signed-in person, who must hold the right `notices`. Refused: a title over 80 characters or words over 600, a grade the school does not have, an event day before today, a last day before today or before the event.
create or replace function public.notice_publish(p_title text, p_body text, p_on date, p_until date, p_grades text[])
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; today date; g text[]; new_id uuid;
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('notices' = any (public.my_rights())) then
    raise exception 'only someone who may write notices can publish one';
  end if;
  today := internal.school_day(me.tenant_id, now());
  g := nullif(array(select distinct x from unnest(coalesce(p_grades, '{}')) x order by x), '{}');
  if btrim(coalesce(p_title, '')) = '' or length(btrim(p_title)) > 80 then
    raise exception 'a notice needs a title of up to 80 characters';
  end if;
  if btrim(coalesce(p_body, '')) = '' or length(btrim(p_body)) > 600 then
    raise exception 'a notice needs words of up to 600 characters';
  end if;
  if g is not null and exists (select from unnest(g) x where not exists (
       select from grade gr where gr.tenant_id = me.tenant_id and gr.code = x)) then
    raise exception 'a notice is for grades the school has';
  end if;
  if p_on is not null and p_on < today then
    raise exception 'the day of an event cannot be before today';
  end if;
  if p_until is not null and (p_until < today or p_until < coalesce(p_on, p_until)) then
    raise exception 'the last day it shows is today or later, and not before the event';
  end if;
  insert into school_notice (tenant_id, title, body, on_date, until_date, grades, published_by)
  values (me.tenant_id, btrim(p_title), btrim(p_body), p_on, p_until, g, me.staff_id)
  returning school_notice.id into new_id;
  return new_id;
end $$;

-- Withdraws a notice of the school, once.
create or replace function public.notice_withdraw(p_notice uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; n school_notice%rowtype;
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('notices' = any (public.my_rights())) then
    raise exception 'only someone who may write notices can withdraw one';
  end if;
  select * into n from school_notice where id = p_notice and tenant_id = me.tenant_id for update;
  if n.id is null then
    raise exception 'no such notice';
  end if;
  if n.withdrawn_at is not null then
    raise exception 'this notice was already withdrawn';
  end if;
  update school_notice set withdrawn_at = now(), withdrawn_by = me.staff_id where id = n.id;
end $$;

-- How many families have a child in these grades now (none = the whole school): the number the confirm step shows.
create or replace function public.notice_families(p_grades text[]) returns integer
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me record;
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('notices' = any (public.my_rights())) then
    raise exception 'only someone who may write notices can count who it reaches';
  end if;
  return (select count(distinct fc.family_id)::int
          from family_child fc join child c on c.id = fc.child_id and c.active and c.tenant_id = me.tenant_id
          where cardinality(coalesce(p_grades, '{}')) = 0 or c.band = any (p_grades));
end $$;

-- A parent's notices: the whole school's and those for the grades their children are in now (a family with no child in school has none).
create or replace function pii.parent_notices(p_parent uuid)
returns table (id uuid, title text, body text, on_date date, until_date date, grades text[], published_at timestamptz)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id from public.parent p where p.id = p_parent
  ), bands as (
    select distinct c.band from me
    join public.family_child fc on fc.family_id = me.family_id
    join public.child c on c.id = fc.child_id and c.active and c.tenant_id = me.tenant_id
  )
  select n.id, n.title, n.body, n.on_date, n.until_date, n.grades, n.published_at
  from me join public.school_notice n on n.tenant_id = me.tenant_id
  where n.withdrawn_at is null and n.until_date >= internal.school_day(me.tenant_id, now())
    and exists (select from bands)
    and (n.grades is null or exists (select from bands b where b.band = any (n.grades)))
  order by (n.on_date is null), n.on_date, n.published_at desc
$$;

-- The right: in the vocabulary, and given by default to the four roles that write to the school's families.
update public.config c
set value = c.value || '[{"code": "notices", "label": "Notices", "group": "office", "sensitive": false}]'::jsonb
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'notices');

-- as 20270309150000, with `notices` for the Owner, Head, Coordinator and Office (a new school starts so)
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees', 'leave',
        'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register']
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today']
      when r.access_group = 'own_classes' then array['assessments', 'children', 'curriculum', 'leave', 'money',
        'register', 'stock', 'tickets', 'timetable', 'today']
      else array['leave', 'money'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

-- the schools already here: the four roles gain the right (a role still at '{}' is left to internal.role_rights, which fills its defaults), unless someone saved that role's rights on Roles and access
update role r set rights = array(select distinct x from unnest(r.rights || array['notices']) x order by x), updated_at = now()
where r.code in ('owner', 'head', 'coordinator', 'office') and r.rights <> '{}' and not 'notices' = any (r.rights)
  and not exists (select from change_log c where c.tenant_id = r.tenant_id and c.table_name = 'role' and c.row_id = r.code);

revoke execute on function public.notice_publish(text, text, date, date, text[]), public.notice_withdraw(uuid),
  public.notice_families(text[]), pii.parent_notices(uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on school_notice to app_web;
    grant execute on function public.notice_publish(text, text, date, date, text[]), public.notice_withdraw(uuid),
      public.notice_families(text[]), pii.parent_notices(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.parent_notices(uuid) to app_engine;
  end if;
end $$;

-- The school's own words to all its parents: school-wide, read by the staff and (through the door) the parents.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'school_notice', null, null, null, 'school_wide', 'what the school tells its parents, in notices')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
