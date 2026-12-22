-- The founders' finance setup (ADR 0281; Nimish, 22 Dec 2026: "build a fully compliant stuff with all these things as switch on/off - incl.
-- gst"; "have the entity also as a choice for most items; will help us map income, expenses etc. to the right entities"; "ensure there is a
-- proper interface for this ; only available for founders").
--
--   * `pii.legal_entity`: the companies and trusts the school runs through. Two today; an owner adds or renames one.
--   * `pii.finance_business`: the five businesses of the profit and loss (school, daycare, clubs, transport, shared): which entity each belongs to
--     when nothing more exact (a contract, a bill, the bank account) says otherwise, and whether what it sells is taxable under GST. No row: not said yet.
--   * `pii.finance_switch`: PF, ESI, professional tax, labour welfare fund, TDS and GST, on or off for an entity from a month. Written once, never
--     changed: turning one on or off adds a row, and the state in a month is the newest row of the latest month at or before it. No row: off.
--     So a past month always reads as it did, and a pay run or an invoice of that month can be explained.
--
-- Nothing reads a switch yet: every one starts off, and no charge, receipt or payslip changes with this file.
--
-- Who: holders of the role `owner` (the founders), and nobody else, whatever right a role is given on Roles and access: `finance_may()`. The tables
-- are in `pii`, which neither service reads, so the doors are the only way in. `change_log` is read by both services, so a registration number is
-- never written there: the log keeps the entity's id, the item, on or off, and the month; the number stays in `pii.finance_switch`. ADDITIVE ONLY. Written to run twice.

create table if not exists pii.legal_entity (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  name       text not null check (btrim(name) <> '' and length(name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists legal_entity_name on pii.legal_entity (tenant_id, lower(btrim(name)));

create table if not exists pii.finance_business (
  tenant_id   uuid not null references tenant(id) on delete cascade,
  code        text not null check (code in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  entity_id   uuid not null references pii.legal_entity(id),
  gst_taxable boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, code)
);

create table if not exists pii.finance_switch (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  entity_id       uuid not null references pii.legal_entity(id),
  item            text not null check (item in ('pf', 'esi', 'pt', 'lwf', 'tds', 'gst')),
  is_on           boolean not null,
  from_month      date not null check (from_month = date_trunc('month', from_month)::date),
  registration_no text check (registration_no is null or (btrim(registration_no) <> '' and length(registration_no) <= 40)),
  set_by          uuid not null references staff(id),
  created_at      timestamptz not null default clock_timestamp(),
  updated_at      timestamptz not null default now(),
  check (not is_on or registration_no is not null)
);
create index if not exists finance_switch_state on pii.finance_switch (entity_id, item, from_month desc, created_at desc);

drop trigger if exists finance_switch_kept on pii.finance_switch;
-- by row, not by statement: a statement's trigger marks a ledger the engine reads and adds to (test_roles), and no service touches this one
create trigger finance_switch_kept before update or delete on pii.finance_switch
  for each row execute function internal.forbid_change();

-- ------------------------------------------------------------------ who may

create or replace function public.finance_may() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select 'owner' = any (internal.my_roles())
$$;

-- The signed-in founder, or a refusal.
create or replace function internal.finance_founder() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select r.staff_id into v from internal.resolve_staff() r;
  if v is null or not public.finance_may() then raise exception 'only a founder opens the school''s finance setup' using errcode = '42501'; end if;
  return v;
end $$;

-- ------------------------------------------------------------------ the read

-- Everything the page shows: the entities, the businesses, each switch as it stands this month with the next change waiting, and the last changes.
create or replace function public.finance_setup_get() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_month date;
begin
  perform internal.finance_founder();
  v_month := date_trunc('month', internal.school_day(v_tenant, now()))::date;
  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'entities', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name) order by e.created_at, e.name)
                          from pii.legal_entity e where e.tenant_id = v_tenant), '[]'),
    'businesses', (select jsonb_agg(jsonb_build_object('code', b.code, 'entity_id', f.entity_id, 'gst_taxable', coalesce(f.gst_taxable, false)) order by b.ord)
                   from unnest(array['school', 'daycare', 'clubs', 'transport', 'shared']) with ordinality b(code, ord)
                   left join pii.finance_business f on f.tenant_id = v_tenant and f.code = b.code),
    'switches', coalesce((select jsonb_agg(jsonb_build_object('entity_id', e.id, 'item', i.item, 'on', coalesce(s.is_on, false),
                                   'since', to_char(r.from_month, 'YYYY-MM'),
                                   'registration_no', case when s.is_on then s.registration_no else coalesce(n.registration_no, s.registration_no) end,
                                   'next_on', n.is_on, 'next_from', to_char(n.from_month, 'YYYY-MM')) order by e.created_at, e.name, i.ord)
                 from pii.legal_entity e
                 cross join unnest(array['pf', 'esi', 'pt', 'lwf', 'tds', 'gst']) with ordinality i(item, ord)
                 left join lateral (select x.is_on, x.from_month, x.registration_no from pii.finance_switch x
                                    where x.entity_id = e.id and x.item = i.item and x.from_month <= v_month
                                    order by x.from_month desc, x.created_at desc limit 1) s on true
                 -- the first month of today's unbroken run: the earliest answered month after the last one that said otherwise
                 left join lateral (select min(m.from_month) as from_month
                                    from (select distinct on (x.from_month) x.is_on, x.from_month from pii.finance_switch x
                                          where x.entity_id = e.id and x.item = i.item and x.from_month <= v_month
                                          order by x.from_month, x.created_at desc) m
                                    where m.from_month > coalesce((select max(o.from_month)
                                      from (select distinct on (x.from_month) x.is_on, x.from_month from pii.finance_switch x
                                            where x.entity_id = e.id and x.item = i.item and x.from_month <= v_month
                                            order by x.from_month, x.created_at desc) o where o.is_on is distinct from s.is_on), '-infinity')) r on true
                 -- the next month whose newest word differs from today's (a later month is answered by its own newest row)
                 left join lateral (select m.is_on, m.from_month, m.registration_no
                                    from (select distinct on (x.from_month) x.is_on, x.from_month, x.registration_no from pii.finance_switch x
                                          where x.entity_id = e.id and x.item = i.item and x.from_month > v_month
                                          order by x.from_month, x.created_at desc) m
                                    where m.is_on is distinct from coalesce(s.is_on, false) order by m.from_month limit 1) n on true
                 where e.tenant_id = v_tenant), '[]'),
    'changes', coalesce((select jsonb_agg(to_jsonb(t) - 'stamped' order by t.stamped desc) from (
                 select l.id, l.table_name as what, l.row_id, l.before, l.after, l.reason, p.name as who, l.at as stamped,
                        to_char(l.at at time zone (select value #>> '{}' from config where tenant_id = v_tenant and key = 'school.time_zone'), 'DD-Mon-YYYY HH24:MI') as at
                 from change_log l left join pii.staff p on p.staff_id = l.staff_id
                 where l.tenant_id = v_tenant and l.table_name in ('legal_entity', 'finance_business', 'finance_switch')
                 order by l.at desc limit 30) t), '[]'));
end $$;

-- ------------------------------------------------------------------ the writes

-- Add an entity (p_id null) or rename one. Returns its id.
create or replace function public.finance_entity_save(p_id uuid, p_name text, p_why text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_name text := btrim(coalesce(p_name, '')); v_was text; v uuid;
begin
  if v_name = '' or length(v_name) > 120 then raise exception 'write the entity''s full legal name, under 120 letters'; end if;
  if exists (select from pii.legal_entity where tenant_id = v_tenant and lower(btrim(name)) = lower(v_name) and id is distinct from p_id) then
    raise exception 'that entity is already on the list';
  end if;
  if p_id is null then
    insert into pii.legal_entity (tenant_id, name) values (v_tenant, v_name) returning id into v;
  else
    select name into v_was from pii.legal_entity where id = p_id and tenant_id = v_tenant for update;
    if not found then raise exception 'that entity was not found'; end if;
    if v_was = v_name then return p_id; end if;
    update pii.legal_entity set name = v_name, updated_at = now() where id = p_id returning id into v;
  end if;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (v_tenant, 'legal_entity', v::text, case when p_id is null then 'insert' else 'update' end,
          case when v_was is not null then jsonb_build_object('name', v_was) end, jsonb_build_object('name', v_name), v_me, 'staff:' || v_me, nullif(btrim(coalesce(p_why, '')), ''));
  return v;
end $$;

-- Which entity a business belongs to, and whether what it sells is taxable. The why is required: an entity is a fact (who signed, billed or was
-- paid), not a preference.
create or replace function public.finance_business_save(p_code text, p_entity uuid, p_taxable boolean, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_was pii.finance_business;
begin
  if coalesce(p_code, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'that is not one of the school''s businesses'; end if;
  perform from pii.legal_entity where id = p_entity and tenant_id = v_tenant;
  if not found then raise exception 'choose the legal entity'; end if;
  if btrim(coalesce(p_why, '')) = '' then raise exception 'say why: the contract, bill or bank account it follows'; end if;
  select * into v_was from pii.finance_business where tenant_id = v_tenant and code = p_code for update;
  if v_was.entity_id = p_entity and v_was.gst_taxable = coalesce(p_taxable, false) then return; end if;
  insert into pii.finance_business (tenant_id, code, entity_id, gst_taxable) values (v_tenant, p_code, p_entity, coalesce(p_taxable, false))
  on conflict (tenant_id, code) do update set entity_id = excluded.entity_id, gst_taxable = excluded.gst_taxable, updated_at = now();
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (v_tenant, 'finance_business', p_code, case when v_was.code is null then 'insert' else 'update' end,
          case when v_was.code is not null then jsonb_build_object('entity_id', v_was.entity_id, 'gst_taxable', v_was.gst_taxable) end,
          jsonb_build_object('entity_id', p_entity, 'gst_taxable', coalesce(p_taxable, false)), v_me, 'staff:' || v_me, btrim(p_why));
end $$;

-- Turn a switch on or off for an entity from a month: this month or later, never a month already over. On needs its registration number. A change
-- replaces every change waiting for that month or a later one (each is answered by a row of its own month, so the newest word wins).
create or replace function public.finance_switch_set(p_entity uuid, p_item text, p_on boolean, p_from date, p_registration text, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_month date; v_was boolean;
  v_reg text := nullif(btrim(coalesce(p_registration, '')), '');
begin
  perform from pii.legal_entity where id = p_entity and tenant_id = v_tenant for update;
  if not found then raise exception 'choose the legal entity'; end if;
  if coalesce(p_item, '') not in ('pf', 'esi', 'pt', 'lwf', 'tds', 'gst') then raise exception 'that is not one of the switches'; end if;
  if p_on is null or p_from is null or p_from <> date_trunc('month', p_from)::date then raise exception 'choose the month it changes from'; end if;
  v_month := date_trunc('month', internal.school_day(v_tenant, now()))::date;
  if p_from < v_month then raise exception 'a month already over is not changed: choose this month or a later one'; end if;
  if p_from > (v_month + interval '24 months') then raise exception 'choose a month within the next two years'; end if;
  if p_on and v_reg is null then raise exception 'a switch turns on with its registration number'; end if;
  if length(v_reg) > 40 then raise exception 'that registration number is too long'; end if;
  select x.is_on into v_was from pii.finance_switch x where x.entity_id = p_entity and x.item = p_item and x.from_month <= p_from
  order by x.from_month desc, x.created_at desc limit 1;
  insert into pii.finance_switch (tenant_id, entity_id, item, is_on, from_month, registration_no, set_by)
  select v_tenant, p_entity, p_item, p_on, m, v_reg, v_me
  from (select p_from as m union select x.from_month from pii.finance_switch x where x.entity_id = p_entity and x.item = p_item and x.from_month > p_from) d;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (v_tenant, 'finance_switch', p_item, 'update', jsonb_build_object('on', coalesce(v_was, false)),
          jsonb_build_object('entity_id', p_entity, 'on', p_on, 'from', to_char(p_from, 'YYYY-MM')), v_me, 'staff:' || v_me, nullif(btrim(coalesce(p_why, '')), ''));
end $$;

-- ------------------------------------------------------------------ the two entities of today (Nimish, 22 Dec 2026)

insert into pii.legal_entity (tenant_id, name, created_at)
select t.id, n.name, now() + n.ord * interval '1 second' from tenant t
cross join (values ('Creducation Technologies Private Limited', 0), ('Creducation School Foundation', 1)) n(name, ord)
where t.slug = 'cornerstone-pune' and not exists (select from pii.legal_entity e where e.tenant_id = t.id);

-- ------------------------------------------------------------------ the right: the page's address needs one (ADR 0198); only an owner starts with it

update public.config c
set value = c.value || '[{"code": "finance", "label": "Finance setup (founders only)", "group": "setup", "sensitive": true}]'::jsonb
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'finance');

update role r set rights = array(select distinct x from unnest(r.rights || array['finance']) x order by x), updated_at = now()
where r.code = 'owner' and r.rights <> '{}' and not 'finance' = any (r.rights);

-- A new school's owner starts with it too (as 20270523100100 left it, with `finance` added for the owner).
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  teaching constant text[] := array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                    'tickets', 'timetable', 'today', 'work'];
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'curriculum_lead', 'Curriculum lead', 'campus', array['head', 'coordinator'], false, 15, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fee_terms', 'fees',
        'leave', 'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today', 'documents',
        'work', 'events', 'playbooks', 'finance']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register',
        'documents', 'work']
      when r.code = 'curriculum_lead' then array['assessments', 'children', 'curriculum', 'leave', 'money', 'stock', 'timetable', 'today', 'work']
      when r.code in ('mentor', 'special_educator', 'curriculum_team') then teaching
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today', 'work']
      when r.access_group = 'own_classes' then teaching
      else array['leave', 'money', 'work'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup', 'documents', 'events', 'playbooks'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
    || case when r.code = 'head' then array['documents', 'events', 'playbooks'] else '{}'::text[] end
    || case when r.code in ('owner', 'founder', 'head', 'coordinator', 'deputy_coordinator', 'special_educator', 'class_teacher')
         then array['child_health'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function public.finance_may(), internal.finance_founder(), public.finance_setup_get(), public.finance_entity_save(uuid, text, text),
  public.finance_business_save(text, uuid, boolean, text), public.finance_switch_set(uuid, text, boolean, date, text, text) from public;
revoke all on pii.legal_entity, pii.finance_business, pii.finance_switch from public;

do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('revoke all on pii.legal_entity, pii.finance_business, pii.finance_switch from %I', r);
    end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_may(), public.finance_setup_get(), public.finance_entity_save(uuid, text, text),
      public.finance_business_save(text, uuid, boolean, text), public.finance_switch_set(uuid, text, boolean, date, text, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'legal_entity', null, null, null, 'school_wide', 'the school''s own companies and trusts; read by the site only through the finance doors (owners)'),
  ('pii', 'finance_business', null, null, null, 'school_wide', 'which entity each business belongs to and whether it is taxable; only through the finance doors (owners)'),
  ('pii', 'finance_switch', null, null, null, 'school_wide', 'PF, ESI, PT, LWF, TDS and GST on or off per entity from a month; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
