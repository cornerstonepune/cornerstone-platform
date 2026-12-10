-- The Curriculum Studio (ADR 0211, #1390): the chain as rows, a build as a row, every human fix kept.
--
--   * `curriculum_step`: ADR 0195's ten steps and two gates per school, in order: key, name, kind (code / ai / person /
--     gate), the prompt purpose an AI step uses and the table its output lands in. Pages draw the chain from it.
--   * `curriculum_build`: one subject + grade + source (framework / objectives / textbook), its reference, the strands
--     chosen, who started it. It points at the existing tables and copies nothing. Maths G1-G4 are made from config
--     `curriculum.scope` and the framework `stmt.scope` names for that subject.
--   * `curriculum_fix`: every human change to a machine output: step, the row changed (table + key), kind (answer /
--     mapping / prompt), before and after, who, when, the prompt version that made the original. A ledger like every
--     other (`internal.forbid_change`): `apply_conventions` takes update, delete and truncate from both services.
--   * Only the engine writes the three tables; the website reads them.
--   * No right of its own: the Studio opens for the existing `curriculum` right, which every educator, coordinator,
--     Curriculum lead and owner holds (Nimish, 2026-12-10: "available to everyone for now").
--
-- ADDITIVE ONLY: three tables, two functions, three triggers. Nothing existing changes shape. Written to run twice.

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
  unique (tenant_id, subject_code, grade, source_kind, source_ref),
  unique (tenant_id, id)
);
comment on table curriculum_build is 'One subject + grade + source (ADR 0211). Points at the existing tables; copies nothing. started_by null: made from what was already live.';
comment on column curriculum_build.strands is 'The strands chosen; empty means the whole source.';

create table if not exists curriculum_fix (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  build_id       uuid not null,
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
  foreign key (tenant_id, step_key) references curriculum_step(tenant_id, key),
  foreign key (tenant_id, build_id) references curriculum_build(tenant_id, id)
);
-- a copy made before the build's key named its school: the same keys as a fresh one
do $$ begin
  if not exists (select from pg_constraint where conname = 'curriculum_build_tenant_id_id_key') then
    alter table curriculum_build add constraint curriculum_build_tenant_id_id_key unique (tenant_id, id);
  end if;
  alter table curriculum_fix drop constraint if exists curriculum_fix_build_id_fkey;
  if not exists (select from pg_constraint where conname = 'curriculum_fix_tenant_id_build_id_fkey') then
    alter table curriculum_fix add constraint curriculum_fix_tenant_id_build_id_fkey
      foreign key (tenant_id, build_id) references curriculum_build(tenant_id, id);
  end if;
end $$;
create index if not exists curriculum_fix_build_idx on curriculum_fix (tenant_id, build_id, step_key);
comment on table curriculum_fix is 'Every human change to a machine output (ADR 0211 item 3). A ledger: update, delete and truncate are refused. Written only by the engine.';

drop trigger if exists curriculum_fix_append_only on curriculum_fix;
drop function if exists internal.curriculum_fix_append_only();
drop trigger if exists curriculum_fix_kept on curriculum_fix;
create trigger curriculum_fix_kept before update or delete or truncate on curriculum_fix
  for each statement execute function internal.forbid_change();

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
    (p_tenant, 'questions', 9, '8 Questions at 4 levels', 'ai', 'skill.question-objective', 'question_objective'),
    (p_tenant, 'checker', 10, '9 Second checker', 'ai', 'skill.lesson.validate', null),
    (p_tenant, 'g2', 11, 'Gate 2', 'gate', null, 'lesson'),
    (p_tenant, 'publish', 12, '10 Publish', 'code', null, null)
  -- what a step is (code, a model, a person, a gate) is the chain's, so a second run puts it right (step 8 calls a model)
  on conflict (tenant_id, key) do update set kind = excluded.kind, prompt_purpose = excluded.prompt_purpose;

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
drop trigger if exists zzz_curriculum_studio on tenant;
create trigger zzz_curriculum_studio after insert on tenant
  for each row execute function internal.curriculum_studio_on_new_school();

select public.curriculum_studio_begins(id) from tenant;

-- The curriculum is the school's own: school-wide, read and written by the engine.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'curriculum_step', null, null, null, 'school_wide', 'the curriculum chain''s steps and gates, as rows'),
  ('public', 'curriculum_build', null, null, null, 'school_wide', 'one curriculum being built: subject, grade, source'),
  ('public', 'curriculum_fix', null, null, null, 'school_wide', 'every human fix to a machine output, append-only')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

-- The engine writes the chain, the builds and the fix log (never changing a fix: the ledger's guard below); the website reads.
revoke execute on function public.curriculum_studio_begins(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert, update on curriculum_step, curriculum_build to app_engine;
    grant select, insert on curriculum_fix to app_engine;
    grant execute on function public.curriculum_studio_begins(uuid) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on curriculum_step, curriculum_build, curriculum_fix to app_web;
    revoke insert, update, delete, truncate on curriculum_step, curriculum_build, curriculum_fix from app_web;
  end if;
end $$;

select internal.apply_conventions();
