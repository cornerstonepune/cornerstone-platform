-- The Curriculum Studio (ADR 0211, #1390): the chain as rows, a build as a row, every human fix kept.
--
--   * `curriculum_step`: ADR 0195's ten steps and two gates per school, in order: key, name, kind (code / ai / person /
--     gate), the prompt purpose an AI step uses and the table its output lands in. Pages draw the chain from it.
--   * `curriculum_build`: one subject + grade + source (framework / objectives / textbook), its reference, the strands
--     chosen, who started it. It points at the existing tables and copies nothing. Maths G1-G4 are made from config
--     `curriculum.scope` and the framework `stmt.scope` names for that subject.
--   * `curriculum_fix`: every human change to a machine output: step, the row changed (table + key), kind (answer /
--     mapping / prompt), before and after, who, when, the prompt version that made the original. Append-only: the
--     database refuses update and delete.
--   * Right `studio` ("Curriculum Studio") in config `access.rights`, given to Owner and Curriculum lead unless the school
--     saved that role on Roles and access.
--
-- ADDITIVE ONLY: three tables, one function, one trigger. Nothing existing changes shape. Written to run twice.

create table if not exists curriculum_step (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  key            text not null check (btrim(key) <> ''),
  ord            integer not null check (ord >= 1),
  name           text not null check (btrim(name) <> ''),
  kind           text not null check (kind in ('code', 'ai', 'person', 'gate')),
  prompt_purpose text,
  output_table   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, key),
  unique (tenant_id, ord),
  check (prompt_purpose is null or kind = 'ai')
);
comment on table curriculum_step is 'The chain of ADR 0195 per school, as rows (ADR 0211): pages draw from it; a new subject adds rows, never code.';

create table if not exists curriculum_build (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenant(id) on delete cascade,
  subject_code text not null check (btrim(subject_code) <> ''),
  grade        text not null check (btrim(grade) <> ''),
  source_kind  text not null check (source_kind in ('framework', 'objectives', 'textbook')),
  source_ref   text not null default '',
  strands      text[] not null default '{}',
  started_by   uuid references staff(id),
  started_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, subject_code, grade, source_kind, source_ref)
);
comment on table curriculum_build is 'One subject + grade + source (ADR 0211). Points at the existing tables; copies nothing. started_by null: made from what was already live.';
comment on column curriculum_build.strands is 'The strands chosen; empty means the whole source.';

create table if not exists curriculum_fix (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  build_id       uuid not null references curriculum_build(id),
  step_key       text not null,
  target_table   text not null check (btrim(target_table) <> ''),
  target_key     text not null check (btrim(target_key) <> ''),
  kind           text not null check (kind in ('answer', 'mapping', 'prompt')),
  before         jsonb,
  after          jsonb,
  prompt_version text,
  "by"           uuid not null references staff(id),
  at             timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, step_key) references curriculum_step(tenant_id, key)
);
create index if not exists curriculum_fix_build_idx on curriculum_fix (tenant_id, build_id, step_key);
comment on table curriculum_fix is 'Every human change to a machine output (ADR 0211 item 3). Append-only: update and delete are refused. Written only through the engine.';

create or replace function internal.curriculum_fix_append_only() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'curriculum_fix is append-only: a fix is never changed or deleted (ADR 0211)';
end $$;
drop trigger if exists curriculum_fix_append_only on curriculum_fix;
create trigger curriculum_fix_append_only before update or delete on curriculum_fix
  for each row execute function internal.curriculum_fix_append_only();

-- A school's chain (ADR 0195 order) and the builds of what is already live: the subject and grades of config
-- `curriculum.scope`, from the framework config `stmt.scope` names for that subject. Run twice, changes nothing.
create or replace function public.curriculum_studio_begins(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  scope jsonb := (select value from config where tenant_id = p_tenant and key = 'curriculum.scope');
  frameworks jsonb := (select value from config where tenant_id = p_tenant and key = 'stmt.scope');
  fw text;
begin
  insert into curriculum_step (tenant_id, key, ord, name, kind, prompt_purpose, output_table) values
    (p_tenant, 'read', 1, '1 Read the source', 'code', null, 'framework_statement'),
    (p_tenant, 'strands', 2, '2 Pick strands', 'person', null, null),
    (p_tenant, 'objectives', 3, '3 Write objectives', 'ai', 'skill.learning-objective', 'learning_objective'),
    (p_tenant, 'link', 4, '4 Link to framework', 'ai', 'statement_match', 'objective_statement'),
    (p_tenant, 'units', 5, '5 Order into units', 'code', null, 'curriculum_unit'),
    (p_tenant, 'g1', 6, 'Gate 1', 'gate', null, 'curriculum_unit'),
    (p_tenant, 'lessons', 7, '6 Lessons', 'ai', 'skill.lesson', 'lesson'),
    (p_tenant, 'misconceptions', 8, '7 Misconceptions', 'ai', null, null),
    (p_tenant, 'questions', 9, '8 Questions at 4 levels', 'code', null, 'question_objective'),
    (p_tenant, 'checker', 10, '9 Second checker', 'ai', 'skill.lesson.validate', null),
    (p_tenant, 'g2', 11, 'Gate 2', 'gate', null, 'lesson'),
    (p_tenant, 'publish', 12, '10 Publish', 'code', null, null)
  on conflict (tenant_id, key) do nothing;

  -- the `studio` right for Owner and Curriculum lead, unless the school saved that role on Roles and access; a role with
  -- no rights yet is left to internal.role_rights, which runs first on a new school
  update role r set rights = array(select distinct x from unnest(r.rights || array['studio']) x order by x), updated_at = now()
  where r.tenant_id = p_tenant and r.code in ('owner', 'curriculum_lead') and r.rights <> '{}'
    and not 'studio' = any (r.rights)
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);

  if scope is null or frameworks is null then
    return;
  end if;
  select f.key into fw from jsonb_each(frameworks) f
  where f.value ->> 'subject' = scope ->> 'subject' order by f.key limit 1;
  if fw is null then
    return;
  end if;
  insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)
  select p_tenant, scope ->> 'subject', g, 'framework', fw
  from jsonb_array_elements_text(scope -> 'grades') g
  on conflict (tenant_id, subject_code, grade, source_kind, source_ref) do nothing;
end $$;

create or replace function internal.curriculum_studio_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.curriculum_studio_begins(new.id);
  return new;
end $$;
-- named to fire after zz_role_rights (triggers fire by name), so the roles have their rights first
drop trigger if exists zzz_curriculum_studio on tenant;
create trigger zzz_curriculum_studio after insert on tenant
  for each row execute function internal.curriculum_studio_on_new_school();

select public.curriculum_studio_begins(id) from tenant;

-- The right, in the vocabulary (a new school's copy comes from supabase/seed/config.json). curriculum_studio_begins gives it.
update public.config c
set value = c.value || '[{"code": "studio", "label": "Curriculum Studio", "group": "teaching", "sensitive": false}]'::jsonb
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'studio');


-- The curriculum is the school's own: school-wide, read and written by the engine.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'curriculum_step', null, null, null, 'school_wide', 'the curriculum chain''s steps and gates, as rows'),
  ('public', 'curriculum_build', null, null, null, 'school_wide', 'one curriculum being built: subject, grade, source'),
  ('public', 'curriculum_fix', null, null, null, 'school_wide', 'every human fix to a machine output, append-only')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

revoke execute on function public.curriculum_studio_begins(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function public.curriculum_studio_begins(uuid) to app_engine;
  end if;
end $$;

select internal.apply_conventions();
