-- The school's documents (ADR 0235; Nimish, 15 Dec 2026: "can we create a document repository within the tool; want to start
-- by uploading the 2 admissions fees documents, will add a couple more"; and "not just founders; docs should be visible to
-- everyone; esp Lakshmi ma'am").
--
-- A document is a file the school keeps for its staff to open: a fee structure, a policy, a form. It has a title, a
-- category, an academic year and a short description, and one or more versions: a replaced file is kept as an older
-- version, never overwritten or deleted.
--
-- * `document`: one row a document: its words and who may open it. `see_roles` empty = every signed-in member of staff
--   (the default); a list of role codes = only people holding one of those roles today, and whoever keeps the library.
--   A removed document (`removed_at`) is hidden from the list; its rows stay.
-- * `document_version`: one row a file, never changed: the bytes (`body`), its name, type and size, who added it, when.
--   The newest is the document's current file. Files live in the database (a PDF is ~100 KB; the cap is 4 MB, the
--   most the site's form takes), so they are backed up with it and private by construction: no bucket, no public link.
-- * The website reaches both only through the doors below: reading checks who may open each document, writing needs the
--   new right `documents` ("Keep the documents"), given to owner, founder, coordinator, head and office. Its role may
--   read every public table (CP-27) but writes neither of these; its pages and the file route call only the doors.
--
-- ADDITIVE ONLY: two tables, nine functions, one right. Written to run twice.

create table if not exists document (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenant(id) on delete cascade,
  title         text not null check (btrim(title) <> '' and length(title) <= 160),
  category      text not null check (btrim(category) <> '' and length(category) <= 60),
  academic_year text check (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  description   text check (length(description) <= 600),
  see_roles     text[] not null default '{}',
  added_by      uuid references staff(id),
  removed_at    timestamptz,
  removed_by    uuid references staff(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists document_tenant_idx on document (tenant_id) where removed_at is null;

create table if not exists document_version (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  document_id uuid not null references document(id),
  n           integer not null check (n >= 1),
  file_name   text not null check (btrim(file_name) <> '' and length(file_name) <= 200),
  mime        text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'text/csv',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                'application/msword', 'application/vnd.ms-excel')),
  size_bytes  integer not null check (size_bytes between 1 and 4194304),
  body        bytea not null check (octet_length(body) = size_bytes),
  added_by    uuid references staff(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (document_id, n)
);

-- A version is never changed: a new file is a new version.
create or replace function internal.document_version_kept() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'a document''s file is never changed: add a new version';
end $$;
drop trigger if exists document_version_kept on document_version;
create trigger document_version_kept before update or delete on document_version
  for each row execute function internal.document_version_kept();

-- The codes of the roles the signed-in person holds today: their main role and every grant open today (as my_rights).
create or replace function internal.my_roles() returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct ro.code), '{}')
  from internal.resolve_staff() me
  cross join lateral (select internal.school_day(me.tenant_id, now()) as d) today
  join role ro on ro.tenant_id = me.tenant_id and (
       ro.code = (select s.role_code from staff s where s.id = me.staff_id)
    or exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.tenant_id = me.tenant_id
               and g.role_code = ro.code and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)))
$$;

-- Whether the signed-in person may open a document with these roles: everyone when none are named, else a holder of one of
-- them, and always whoever keeps the documents.
create or replace function internal.document_open_to_me(p_see_roles text[]) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select from internal.resolve_staff())
     and (cardinality(p_see_roles) = 0 or 'documents' = any (public.my_rights()) or p_see_roles && internal.my_roles())
$$;

-- The caller's staff id when they keep the documents; refused otherwise.
create or replace function internal.document_keeper() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select staff_id into v from internal.resolve_staff();
  if v is null or not 'documents' = any (public.my_rights()) then
    raise exception 'only someone who keeps the documents can change them';
  end if;
  return v;
end $$;

create or replace function internal.document_check(p_title text, p_category text, p_year text, p_description text,
                                                    p_see_roles text[], p_tenant uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if btrim(coalesce(p_title, '')) = '' then raise exception 'give the document a title'; end if;
  if btrim(coalesce(p_category, '')) = '' then raise exception 'choose a category'; end if;
  if p_year is not null and p_year !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'the year reads like 2027-28'; end if;
  if length(coalesce(p_description, '')) > 600 then raise exception 'keep the description under 600 characters'; end if;
  if exists (select from unnest(p_see_roles) r where not exists (select from role where tenant_id = p_tenant and code = r)) then
    raise exception 'a role chosen is not one of the school''s';
  end if;
end $$;

-- Every document the signed-in person may open, with its current file.
create or replace function public.documents_list()
returns table (id uuid, title text, category text, academic_year text, description text, see_roles text[], versions integer,
               version_id uuid, file_name text, mime text, size_bytes integer, added_at timestamptz, added_by text)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.id, d.title, d.category, d.academic_year, d.description, d.see_roles,
         (select count(*)::integer from document_version x where x.document_id = d.id),
         v.id, v.file_name, v.mime, v.size_bytes, v.created_at, ps.name
  from document d
  join lateral (select * from document_version x where x.document_id = d.id order by x.n desc limit 1) v on true
  left join pii.staff ps on ps.staff_id = v.added_by
  where d.tenant_id = public.my_tenant() and d.removed_at is null and internal.document_open_to_me(d.see_roles)
  order by d.category, d.academic_year desc nulls last, d.title
$$;

-- A document's files, newest first.
create or replace function public.document_versions(p_document uuid)
returns table (version_id uuid, n integer, file_name text, size_bytes integer, added_at timestamptz, added_by text)
language sql stable security definer set search_path = public, pg_temp as $$
  select v.id, v.n, v.file_name, v.size_bytes, v.created_at, ps.name
  from document d
  join document_version v on v.document_id = d.id
  left join pii.staff ps on ps.staff_id = v.added_by
  where d.id = p_document and d.tenant_id = public.my_tenant() and d.removed_at is null
    and internal.document_open_to_me(d.see_roles)
  order by v.n desc
$$;

-- One file, to open or download: nothing when the person may not open its document.
create or replace function public.document_file(p_version uuid)
returns table (file_name text, mime text, body bytea)
language sql stable security definer set search_path = public, pg_temp as $$
  select v.file_name, v.mime, v.body
  from document_version v
  join document d on d.id = v.document_id
  where v.id = p_version and d.tenant_id = public.my_tenant() and d.removed_at is null
    and internal.document_open_to_me(d.see_roles)
$$;

-- A new document with its first file.
create or replace function public.document_add(p_title text, p_category text, p_year text, p_description text, p_see_roles text[],
                                                p_file_name text, p_mime text, p_body bytea) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.document_keeper(); v_tenant uuid := public.my_tenant(); v_id uuid;
begin
  perform internal.document_check(p_title, p_category, p_year, p_description, coalesce(p_see_roles, '{}'), v_tenant);
  insert into document (tenant_id, title, category, academic_year, description, see_roles, added_by)
  values (v_tenant, btrim(p_title), btrim(p_category), nullif(btrim(coalesce(p_year, '')), ''), nullif(btrim(coalesce(p_description, '')), ''),
          coalesce(p_see_roles, '{}'), v_me)
  returning id into v_id;
  insert into document_version (tenant_id, document_id, n, file_name, mime, size_bytes, body, added_by)
  values (v_tenant, v_id, 1, btrim(p_file_name), p_mime, octet_length(p_body), p_body, v_me);
  return v_id;
end $$;

-- A new file for a document: the old ones stay as earlier versions.
create or replace function public.document_replace(p_document uuid, p_file_name text, p_mime text, p_body bytea) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.document_keeper(); v_tenant uuid := public.my_tenant(); v_n integer;
begin
  perform from document where id = p_document and tenant_id = v_tenant and removed_at is null for update;
  if not found then raise exception 'that document was not found'; end if;
  select coalesce(max(n), 0) + 1 into v_n from document_version where document_id = p_document;
  insert into document_version (tenant_id, document_id, n, file_name, mime, size_bytes, body, added_by)
  values (v_tenant, p_document, v_n, btrim(p_file_name), p_mime, octet_length(p_body), p_body, v_me);
  update document set updated_at = now() where id = p_document;
  return v_n;
end $$;

-- A document's words and who may open it.
create or replace function public.document_set(p_document uuid, p_title text, p_category text, p_year text, p_description text,
                                                p_see_roles text[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.document_keeper(); v_tenant uuid := public.my_tenant();
begin
  perform internal.document_check(p_title, p_category, p_year, p_description, coalesce(p_see_roles, '{}'), v_tenant);
  update document set title = btrim(p_title), category = btrim(p_category), academic_year = nullif(btrim(coalesce(p_year, '')), ''),
         description = nullif(btrim(coalesce(p_description, '')), ''), see_roles = coalesce(p_see_roles, '{}')
  where id = p_document and tenant_id = v_tenant and removed_at is null;
  if not found then raise exception 'that document was not found'; end if;
end $$;

-- A document taken off the list; its rows and files stay.
create or replace function public.document_remove(p_document uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.document_keeper();
begin
  update document set removed_at = now(), removed_by = v_me
  where id = p_document and tenant_id = public.my_tenant() and removed_at is null;
  if not found then raise exception 'that document was not found'; end if;
end $$;

-- The right: in the vocabulary, given to the roles that keep the school's papers (also where a school saved a role's rights
-- on Roles and access, as fee_terms was for the owner: an owner can take it off again there).
update public.config c
set value = c.value || '[{"code": "documents", "label": "Keep the documents", "group": "setup", "sensitive": false}]'::jsonb
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'documents');

update role r set rights = array(select distinct x from unnest(r.rights || array['documents']) x order by x), updated_at = now()
where r.code in ('owner', 'founder', 'coordinator', 'head', 'office')
  and r.rights <> '{}'  -- a role still at '{}' waits for internal.role_rights, which fills it with `documents` too
  and not 'documents' = any (r.rights);

-- A new school's roles start with it too (the one place a school's starting rights are written, as 20270415090000 left it,
-- with `documents` added).
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  teaching constant text[] := array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                    'tickets', 'timetable', 'today'];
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
  -- Curriculum lead (ADR 0199): reads the whole school's children's work to shape the curriculum
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'curriculum_lead', 'Curriculum lead', 'campus', array['head', 'coordinator'], false, 15, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fee_terms', 'fees',
        'leave', 'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today', 'documents']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register', 'documents']
      when r.code = 'curriculum_lead' then array['assessments', 'children', 'curriculum', 'leave', 'money', 'stock', 'timetable', 'today']
      -- teaching roles in the 'everything' group: the teaching screens, no money or family screens (ADR 0199)
      when r.code in ('mentor', 'special_educator', 'curriculum_team') then teaching
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today']
      when r.access_group = 'own_classes' then teaching
      else array['leave', 'money'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup', 'documents'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
    || case when r.code = 'head' then array['documents'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.document_version_kept(), internal.my_roles(), internal.document_open_to_me(text[]),
  internal.document_keeper(), internal.document_check(text, text, text, text, text[], uuid),
  public.documents_list(), public.document_versions(uuid), public.document_file(uuid),
  public.document_add(text, text, text, text, text[], text, text, bytea), public.document_replace(uuid, text, text, bytea),
  public.document_set(uuid, text, text, text, text, text[]), public.document_remove(uuid) from public;
revoke all on document, document_version from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site reads and writes documents only through these doors
    -- (it may read them, as every public table, CP-27; it writes neither: every page and the file route go through the doors)
    revoke insert, update, delete, truncate on document, document_version from app_web;
    grant execute on function public.documents_list(), public.document_versions(uuid), public.document_file(uuid),
      public.document_add(text, text, text, text, text[], text, text, bytea), public.document_replace(uuid, text, text, bytea),
      public.document_set(uuid, text, text, text, text, text[]), public.document_remove(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on document, document_version from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on document, document_version from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'document', null, null, null, 'school_wide', 'a school document''s title, category, year, description and the roles that may open it: no child, no family; the site writes it only through the doors and lists it through documents_list, which keeps to who may open each'),
  ('public', 'document_version', null, null, null, 'school_wide', 'a school document''s file (fee structures, policies, forms) and who added it: no child, no family; the site writes it only through the doors and opens a file only through document_file, which keeps to who may open its document')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
