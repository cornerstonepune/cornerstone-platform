-- Roles and access (SO-roles, ADR 0174). Nimish, 8 Dec 2026: "a simple select/unselect of what a role can see/do and
-- then a person can have multiple roles".
--
--   * `role.rights`: the screens a role opens, as codes of the config row `access.rights` (the vocabulary, with labels,
--     menu groups and which are sensitive). A person's rights are every right of every role they hold today: their
--     staff row's role and each open grant (`my_rights`). The menu and each page's door read them.
--   * `role.reach`: whose records a role reads, kind by kind ({"papers": "none", ...}), over its access group's rows
--     in `access_reach`. A role with no group (Office) reads only the kinds its own `reach` names. The database checks
--     it on every read (`my_reach`, `my_ids`), so a screen switched on never shows more than the reach allows.
--   * Every change is a `change_log` row (table 'role'), with who and why: no new table.
--   * Seeded so that nobody's access changes today: each role gets what the menu and the pages give it now (ADR 0171
--     item 3); one new role, `office` (fees, daycare, receipts, families, the register), with no children's work.
--
-- Functions: my_rights (the one rule), role_give / role_end (a person given or losing a school-wide role), role_save (the one door that changes a role, refusing to leave nobody able to
-- change roles), role_add (a new role, copied from another), internal.role_rights (a school's starting rows) and its
-- new-school trigger. my_reach and my_ids are replaced, same signatures. ADDITIVE ONLY. Written to run twice.

alter table role add column if not exists rights text[] not null default '{}';
alter table role add column if not exists reach jsonb not null default '{}';
comment on column role.rights is
  'The screens a person holding this role opens (ADR 0174): codes of config access.rights. Changed only by role_save.';
comment on column role.reach is
  'Whose records this role reads, by kind (ADR 0174): {"<kind>": "all"|"own"|"none"} over its access group''s rows; a role with no group reads only what this names. Changed only by role_save.';

do $$ begin
  if not exists (select from pg_constraint where conname = 'role_reach_shape') then
    alter table role add constraint role_reach_shape check (
      jsonb_typeof(reach) = 'object'
      and not jsonb_path_exists(reach, '$.* ? (@ != "all" && @ != "own" && @ != "none")')
      and reach - array['children', 'enrolment', 'staff', 'notes', 'papers', 'answers', 'learning', 'reports',
                         'who_looked', 'consent'] = '{}'::jsonb);
  end if;
end $$;

-- Whose records the signed-in person reads of one kind: the widest of their roles today. A role's own `reach` wins
-- over its group's row; a role with neither reads none.
create or replace function public.my_reach(p_kind text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case max(case coalesce(ro.reach ->> p_kind, r.reach) when 'all' then 2 when 'own' then 1 else 0 end)
             when 2 then 'all' when 1 then 'own' else 'none' end
    from internal.resolve_staff() me
    cross join lateral (select internal.school_day(me.tenant_id, now()) as d) today
    join staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
      and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)
    join role ro on ro.tenant_id = g.tenant_id and ro.code = g.role_code
    left join access_reach r on r.tenant_id = ro.tenant_id and r.group_code = ro.access_group and r.kind_code = p_kind
  ), 'none')
$$;

-- The same function as 20270125190000 with one change: a class grant counts where its role reads 'own' of the kind,
-- by the role's own `reach` first, then its group's row.
create or replace function public.my_ids(p_kind text, p_key_type text) returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (
    select m.staff_id, m.tenant_id, internal.school_day(m.tenant_id, now()) as d from internal.resolve_staff() m
  ), cls as (
    select distinct g.school_class_id as id, me.tenant_id, me.d
    from me
    join staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
      and g.valid_from <= me.d and (g.valid_to is null or g.valid_to > me.d)
    join role ro on ro.tenant_id = g.tenant_id and ro.code = g.role_code
    left join access_reach r on r.tenant_id = ro.tenant_id and r.group_code = ro.access_group and r.kind_code = p_kind
    where g.school_class_id is not null and coalesce(ro.reach ->> p_kind, r.reach) = 'own'
  ), kids as (
    select e.child_id from enrolment e join cls on e.tenant_id = cls.tenant_id and e.class_id = cls.id
    where e.from_date <= cls.d and (e.to_date is null or e.to_date > cls.d)
    union
    select si.child_id from capture c
      join sheet_instance si on si.id = c.sheet_instance_id and si.child_id is not null
    where c.uploaded_by = (select staff_id from me) and c.superseded_by is null
      and c.tenant_id = (select tenant_id from me)
  ), sheets as (
    select si.id from sheet_instance si
    where si.tenant_id = (select tenant_id from me)
      and (si.child_id in (select child_id from kids)
           or (si.child_id is null and si.section in (select sc.label from school_class sc join cls on sc.id = cls.id))
           or exists (select 1 from capture c where c.sheet_instance_id = si.id and c.superseded_by is null
                        and c.uploaded_by = (select staff_id from me)))
  ), caps as (
    select c.id from capture c join sheets s on s.id = c.sheet_instance_id
    union
    select c.id from capture c
    where c.uploaded_by = (select staff_id from me) and c.tenant_id = (select tenant_id from me)
  )
  select coalesce(case p_key_type
    when 'class' then (select array_agg(id) from cls)
    when 'child' then (select array_agg(child_id) from kids)
    when 'note' then (select array_agg(n.id) from pii.educator_note n join cls
                        on n.tenant_id = cls.tenant_id and n.class_id = cls.id)
    when 'sheet' then (select array_agg(id) from sheets)
    when 'capture' then (select array_agg(id) from caps)
    when 'run' then (select array_agg(f.id) from flow_run f
                       where f.tenant_id = (select tenant_id from me)
                         and (f.uploaded_by = (select staff_id from me)
                              or (f.result ? 'copies' and exists (
                                    select 1 from jsonb_array_elements(case when jsonb_typeof(f.result -> 'copies') = 'array'
                                                                            then f.result -> 'copies' else '[]'::jsonb end) k
                                    where k ->> 'capture_id' in (select id::text from caps)))))
    when 'parent_note' then (select array_agg(n.id) from parent_note n
                               where n.tenant_id = (select tenant_id from me) and n.child_id in (select child_id from kids))
    when 'item_result' then (select array_agg(r.id) from item_result r where r.capture_id in (select id from caps))
  end, '{}'::uuid[])
$$;

-- The signed-in person's rights: every right of every role they hold today (their staff row's role, and each open
-- grant). Nobody signed in: none.
create or replace function public.my_rights() returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct x order by x), '{}')
  from internal.resolve_staff() me
  cross join lateral (select internal.school_day(me.tenant_id, now()) as d) today
  join role ro on ro.tenant_id = me.tenant_id and (
       ro.code = (select s.role_code from staff s where s.id = me.staff_id)
    or exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.tenant_id = me.tenant_id
               and g.role_code = ro.code and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)))
  cross join lateral unnest(ro.rights) x
$$;

-- Whether anyone active can still open Roles and access, in a school.
create or replace function internal.someone_keeps_roles(p_tenant uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select from staff s join role ro on ro.tenant_id = s.tenant_id and 'roles' = any (ro.rights)
    where s.tenant_id = p_tenant and s.active and (
      ro.code = s.role_code
      -- a grant that ends on a date does not count: tomorrow it may be gone
      or exists (select from staff_role_grant g where g.staff_id = s.id and g.role_code = ro.code
                 and g.valid_from <= internal.school_day(p_tenant, now()) and g.valid_to is null)))
$$;

-- The one door that changes a role: its name, its rights and its reach, by a person whose rights include 'roles'.
-- Refused: a right not in config access.rights, a reach that is not all/own/none of a known kind, a change that
-- would leave nobody able to open Roles and access, a sensitive right turned on with no reason. Logged in change_log.
create or replace function public.role_save(p_role text, p_label text, p_rights text[], p_reach jsonb, p_reason text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; was role%rowtype; known text[]; sensitive text[]; added text[];
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('roles' = any (public.my_rights())) then
    raise exception 'only someone who may change roles and access can change a role';
  end if;
  perform pg_advisory_xact_lock(hashtext('roles and access'), hashtext(me.tenant_id::text));
  select * into was from role where tenant_id = me.tenant_id and code = p_role for update;
  if was.code is null then
    raise exception 'no such role';
  end if;
  -- the Owner role (Nimish, 8 Dec 2026: Nimish and Aseem) manages every role, itself included; only an owner changes it,
  -- and it always keeps Roles and access
  if was.code = 'owner' and not exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.role_code = 'owner'
                    and g.valid_from <= internal.school_day(me.tenant_id, now())
                    and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))) then
    raise exception 'only an owner changes the Owner role';
  end if;
  if was.code = 'owner' and not ('roles' = any (coalesce(p_rights, '{}'))) then
    raise exception 'the Owner role always keeps Roles and access';
  end if;
  if 'roles' = any (coalesce(p_rights, '{}')) and was.scope <> 'campus' then
    raise exception 'roles and access is given only to a school-wide role';
  end if;
  if was.access_group is distinct from 'own_classes'
     and exists (select from jsonb_each_text(coalesce(p_reach, '{}')) e where e.value = 'own') then
    raise exception 'their classes means a class role: a school-wide role reads the whole school or none';
  end if;
  -- nobody but an owner widens a role they hold themselves: someone else gives you more
  if not exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.role_code = 'owner'
                    and g.valid_from <= internal.school_day(me.tenant_id, now())
                    and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now())))
     and (was.code = (select role_code from staff where id = me.staff_id)
      or exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.role_code = was.code
                 and g.valid_from <= internal.school_day(me.tenant_id, now())
                 and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))))
     and (exists (select from unnest(coalesce(p_rights, '{}')) x where not x = any (was.rights))
          or exists (select from jsonb_each_text(coalesce(p_reach, '{}')) e
                     where (case e.value when 'all' then 2 when 'own' then 1 else 0 end)
                         > (case coalesce(was.reach ->> e.key, (select r.reach from access_reach r where r.tenant_id = me.tenant_id
                                   and r.group_code = was.access_group and r.kind_code = e.key), 'none')
                            when 'all' then 2 when 'own' then 1 else 0 end))) then
    raise exception 'you hold this role: someone else who may change roles widens it';
  end if;
  select coalesce(array_agg(r ->> 'code'), '{}'), coalesce(array_agg(r ->> 'code') filter (where (r ->> 'sensitive')::boolean), '{}')
    into known, sensitive
  from config c, jsonb_array_elements(c.value) r where c.key = 'access.rights' and c.tenant_id = me.tenant_id;
  if not (coalesce(p_rights, '{}') <@ known) then
    raise exception 'unknown right: %', array_to_string(array(select x from unnest(p_rights) x where not x = any (known)), ', ');
  end if;
  added := array(select x from unnest(p_rights) x where not x = any (was.rights));
  if added && sensitive and btrim(coalesce(p_reason, '')) = '' then
    raise exception 'turning on a sensitive right says why';
  end if;
  update role set label = coalesce(nullif(btrim(p_label), ''), label),
                  rights = array(select distinct x from unnest(coalesce(p_rights, '{}')) x order by x),
                  reach = coalesce(p_reach, '{}'::jsonb), updated_at = now()
  where tenant_id = me.tenant_id and code = p_role;
  if not internal.someone_keeps_roles(me.tenant_id) then
    raise exception 'nobody would be left who can change roles and access';
  end if;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (me.tenant_id, 'role', p_role, 'update',
          jsonb_build_object('label', was.label, 'rights', was.rights, 'reach', was.reach),
          (select jsonb_build_object('label', label, 'rights', rights, 'reach', reach) from role
           where tenant_id = me.tenant_id and code = p_role),
          me.staff_id, 'roles and access', nullif(btrim(coalesce(p_reason, '')), ''));
end $$;

-- A new school-wide role, copied from another (its rights and reach, no people). Its code is made from its name.
create or replace function public.role_add(p_label text, p_copy_from text, p_reason text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; src role%rowtype; new_code text;
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('roles' = any (public.my_rights())) then
    raise exception 'only someone who may change roles and access can add a role';
  end if;
  if btrim(coalesce(p_label, '')) = '' then
    raise exception 'a role has a name';
  end if;
  new_code := trim(both '_' from regexp_replace(lower(btrim(p_label)), '[^a-z0-9]+', '_', 'g'));
  if new_code = '' or exists (select from role where tenant_id = me.tenant_id and (code = new_code or lower(label) = lower(btrim(p_label)))) then
    raise exception 'there is already a role with this name';
  end if;
  select * into src from role where tenant_id = me.tenant_id and code = p_copy_from;
  if src.code is null then
    raise exception 'no such role to copy';
  end if;
  -- a copy of a class role would read 'own' of no class: a new role is school-wide, its group the source's only if
  -- that is 'everything', else none (its own reach says what it reads)
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, rights, reach)
  values (me.tenant_id, new_code, btrim(p_label), 'campus', array['head', 'coordinator'], false,
          (select coalesce(max(ord), 0) + 1 from role where tenant_id = me.tenant_id),
          case when src.access_group = 'everything' then 'everything' end,
          array_remove(coalesce(src.rights, '{}'), 'roles'), coalesce(src.reach, '{}'));
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (me.tenant_id, 'role', new_code, 'insert', null,
          jsonb_build_object('label', btrim(p_label), 'copied_from', p_copy_from), me.staff_id, 'roles and access',
          nullif(btrim(coalesce(p_reason, '')), ''));
  return new_code;
end $$;

-- A person is given a school-wide role, or loses one, here (class roles stay on Staff and classes, by the engine's
-- grant doors). By someone holding 'roles'; never leaving nobody able to change roles; logged in change_log
-- (table 'staff_role_grant'). Giving a role whose rights include a sensitive one says why.
create or replace function public.role_give(p_staff uuid, p_role text, p_reason text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; ro role%rowtype; today date; new_id uuid; sensitive text[];
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('roles' = any (public.my_rights())) then
    raise exception 'only someone who may change roles and access can give a role';
  end if;
  select * into ro from role where tenant_id = me.tenant_id and code = p_role;
  if ro.code is null then
    raise exception 'no such role';
  end if;
  if ro.scope <> 'campus' then
    raise exception 'a class role is given with its class, on Staff and classes';
  end if;
  if not exists (select from staff where id = p_staff and tenant_id = me.tenant_id and active) then
    raise exception 'no such member of staff';
  end if;
  if p_role = 'owner' and not exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.role_code = 'owner'
                    and g.valid_from <= internal.school_day(me.tenant_id, now())
                    and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))) then
    raise exception 'only an owner gives the Owner role';
  end if;
  if p_staff = me.staff_id then
    raise exception 'someone else gives you a role';
  end if;
  perform pg_advisory_xact_lock(hashtext('roles and access'), hashtext(me.tenant_id::text));
  today := internal.school_day(me.tenant_id, now());
  select coalesce(array_agg(r ->> 'code') filter (where (r ->> 'sensitive')::boolean), '{}') into sensitive
  from config c, jsonb_array_elements(c.value) r where c.key = 'access.rights' and c.tenant_id = me.tenant_id;
  if ro.rights && sensitive and btrim(coalesce(p_reason, '')) = '' then
    raise exception 'giving a role with a sensitive right says why';
  end if;
  select id into new_id from staff_role_grant where staff_id = p_staff and role_code = p_role and school_class_id is null
    and valid_from <= today and (valid_to is null or valid_to > today);
  if new_id is not null then
    return new_id;  -- already held
  end if;
  insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
  values (me.tenant_id, p_staff, p_role, today, me.staff_id::text)
  returning id into new_id;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (me.tenant_id, 'staff_role_grant', new_id::text, 'insert', null,
          jsonb_build_object('staff_id', p_staff, 'role', p_role), me.staff_id, 'roles and access',
          nullif(btrim(coalesce(p_reason, '')), ''));
  return new_id;
end $$;

create or replace function public.role_end(p_staff uuid, p_role text, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; today date; n int;
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('roles' = any (public.my_rights())) then
    raise exception 'only someone who may change roles and access can take a role away';
  end if;
  if (select scope from role where tenant_id = me.tenant_id and code = p_role) is distinct from 'campus' then
    raise exception 'a class role is ended with its class, on Staff and classes';
  end if;
  if p_role = 'owner' and not exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.role_code = 'owner'
                    and g.valid_from <= internal.school_day(me.tenant_id, now())
                    and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))) then
    raise exception 'only an owner ends the Owner role';
  end if;
  if exists (select from staff where id = p_staff and tenant_id = me.tenant_id and role_code = p_role) then
    raise exception 'this is the person''s main role on the staff list: change it on Staff and classes';
  end if;
  perform pg_advisory_xact_lock(hashtext('roles and access'), hashtext(me.tenant_id::text));
  today := internal.school_day(me.tenant_id, now());
  -- a grant that began today ends today (valid_to = valid_from: never in force); an older one ends from today
  update staff_role_grant set valid_to = greatest(today, valid_from), updated_at = now()
  where tenant_id = me.tenant_id and staff_id = p_staff and role_code = p_role and school_class_id is null
    and valid_from <= today and (valid_to is null or valid_to > today);
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'this person does not hold this role';
  end if;
  if not internal.someone_keeps_roles(me.tenant_id) then
    raise exception 'nobody would be left who can change roles and access';
  end if;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (me.tenant_id, 'staff_role_grant',
          (select string_agg(id::text, ',') from staff_role_grant where staff_id = p_staff and role_code = p_role
             and school_class_id is null and valid_to = greatest(today, valid_from)), 'end', jsonb_build_object('staff_id', p_staff, 'role', p_role),
          null, me.staff_id, 'roles and access', nullif(btrim(coalesce(p_reason, '')), ''));
end $$;

-- A school's starting rights, as the menu and pages gave them before this (ADR 0171 item 3): the 'everything' group
-- every screen but Roles and access; the class roles the teaching screens, leave, claims and stock; any other role
-- leave and claims. School setup: the coordinator and co-founder; Roles and access: the same two. A role whose
-- rights were ever saved (a change_log row) is left as it is.
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  -- Owner (Nimish, 8 Dec 2026): held by the founders, manages every role including itself. Given by a grant, never by
  -- this file.
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees', 'leave',
        'money', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'receipts', 'register']
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today']
      when r.access_group = 'own_classes' then array['assessments', 'children', 'curriculum', 'leave', 'money',
        'register', 'stock', 'tickets', 'timetable', 'today']
      else array['leave', 'money'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

create or replace function internal.role_rights_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.role_rights(new.id);
  return new;
end $$;

-- after the roles and their groups are made (same-event triggers fire in name order)
drop trigger if exists zz_role_rights on tenant;
create trigger zz_role_rights after insert on tenant for each row execute function internal.role_rights_on_new_school();

select internal.role_rights(id) from tenant;

-- Changes, on Roles and access: change_log is school-wide (its web_all policy); the page reads its 'role' rows.

revoke execute on function public.my_rights(), public.role_save(text, text, text[], jsonb, text),
  public.role_add(text, text, text), public.role_give(uuid, text, text), public.role_end(uuid, text, text), internal.someone_keeps_roles(uuid), internal.role_rights(uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.my_rights(), public.role_save(text, text, text[], jsonb, text),
      public.role_add(text, text, text), public.role_give(uuid, text, text), public.role_end(uuid, text, text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function public.my_rights() to app_engine;
  end if;
end $$;

select internal.apply_conventions();
