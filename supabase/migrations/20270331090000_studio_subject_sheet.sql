-- The subject sheet (Curriculum Studio ticket 05, #1394; SPEC "Prompt = core + subject sheet";
-- ADR 0195, core prompt and subject sheet; ADR 0211, the Studio).
--
-- An AI step's prompt is a locked core (git: the skill's frame and SKILL.md, or a prompt file, with one `{{sheet}}` slot)
-- plus a subject sheet: this subject's words, rules and examples for that purpose, one row per subject, purpose and
-- version. The engine composes core + sheet (engine/core/prompt_sheet.py). Maths' wording before the split is the first
-- maths sheet (NUM, version 1), seeded by `engine load --settings`, so every prompt row keeps its words and which version
-- is active does not change.
--
--   * A version's words are never rewritten and a row is never removed: a change is a new version. Only `active` moves,
--     one active sheet per subject and purpose (ticket 06 moves it after a score meets the bars). The trigger below keeps
--     the rows, for every role: the engine's grant (and apply_conventions') reaches update and delete, the trigger refuses
--     both but a move of `active`.
--   * The website only reads (its grant); the engine writes.
--
-- ADDITIVE ONLY: one table, one function, two triggers. Nothing existing changes shape. Written to run twice.

create table if not exists prompt_sheet (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  purpose     text not null check (btrim(purpose) <> ''),
  subject     text not null,
  version     integer not null check (version >= 1),
  text        text not null check (btrim(text) <> '' and position('{{sheet}}' in text) = 0),
  active      boolean not null default false,
  made_by     uuid references staff(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, purpose, subject, version),
  foreign key (tenant_id, subject) references subject(tenant_id, code)
);
create unique index if not exists prompt_sheet_one_active_idx on prompt_sheet (tenant_id, purpose, subject) where (active);
comment on table prompt_sheet is 'A subject''s sheet for one prompt purpose, versioned (#1394): the locked core plus this is the prompt. A version''s words are never rewritten; only active moves. made_by null: seeded.';

-- a version is kept as written: an update may move `active` alone (and the clock); delete and truncate are refused
create or replace function internal.prompt_sheet_kept() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE'
     and (new.id, new.tenant_id, new.purpose, new.subject, new.version, new.text, new.made_by, new.created_at)
         is not distinct from (old.id, old.tenant_id, old.purpose, old.subject, old.version, old.text, old.made_by, old.created_at) then
    return new;
  end if;
  raise exception 'prompt_sheet keeps every version as written: a new version is a new row (%)', tg_op
    using errcode = 'insufficient_privilege';
end $$;
drop trigger if exists prompt_sheet_kept on prompt_sheet;
create trigger prompt_sheet_kept before update or delete on prompt_sheet
  for each row execute function internal.prompt_sheet_kept();
drop trigger if exists prompt_sheet_kept_whole on prompt_sheet;
create trigger prompt_sheet_kept_whole before truncate on prompt_sheet
  for each statement execute function internal.prompt_sheet_kept();

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'prompt_sheet', null, null, null, 'school_wide', 'a subject''s sheet of one prompt, versioned: the core plus it is the prompt')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert, update (active, updated_at) on prompt_sheet to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on prompt_sheet to app_web;
    revoke insert, update, delete, truncate on prompt_sheet from app_web;
  end if;
end $$;

select internal.apply_conventions();
