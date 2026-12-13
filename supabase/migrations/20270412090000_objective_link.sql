-- The maths web (ADR 0223): one objective needs, helps, or is the same idea as another objective.
--
-- Mastery is not a line (Nimish, 13 Dec 2026): a child reaches an objective through the objectives it needs, and an idea
-- comes back in later grades with bigger numbers. Until now the only links were `skill_prerequisite` (skill to skill, seeded
-- all-to-all, never checked) and nothing between objectives. This table holds links between objectives:
--
--   * `needs`: `from_code` cannot be learnt before `to_code` (the arrow of the web). Never round in a circle (trigger).
--   * `helps`: `to_code` makes `from_code` easier but is not needed.
--   * `same_idea`: `from_code` (later) is `to_code` (earlier) again; with no bigger numbers it is a repeat to look at.
--
-- Every link traces to the run that made it: `run_id` is a `flow_run` row, never a loose id (342 old Cambridge links point
-- at run ids that were never stored; that must not happen again). A link is `proposed` by code or a model, `checked` by a
-- different maker (a person or a checker), or `sent_back` / `retired` (kept, never deleted, so the system can learn from
-- what was refused).
--
-- ADDITIVE ONLY: one new table (school-wide data, CP-4), one trigger function. Nothing existing changes. Written to run twice.

create table if not exists objective_link (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  from_code   text not null,
  to_code     text not null,
  kind        text not null check (kind in ('needs', 'helps', 'same_idea')),
  rule        text not null default '',   -- which rule or prompt proposed it, in words a person reads
  status      text not null default 'proposed' check (status in ('proposed', 'checked', 'sent_back', 'retired')),
  run_id      uuid not null references flow_run(id),
  made_by     text not null check (btrim(made_by) <> ''),
  checked_by  text,
  checked_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (tenant_id, from_code) references learning_objective(tenant_id, code) on update cascade,
  foreign key (tenant_id, to_code) references learning_objective(tenant_id, code) on update cascade,
  constraint objective_link_not_itself check (from_code <> to_code),
  constraint objective_link_checker_is_not_maker check (
    checked_by is null or (btrim(checked_by) <> '' and lower(btrim(checked_by)) <> lower(btrim(made_by)))),
  constraint objective_link_checked_has_checker check (
    (status = 'checked') = (checked_by is not null and checked_at is not null) or status in ('sent_back', 'retired'))
);
-- One standing link of a kind between two objectives (sent back and retired ones are history).
create unique index if not exists objective_link_one_idx
  on objective_link (tenant_id, from_code, to_code, kind) where status in ('proposed', 'checked');
create index if not exists objective_link_to_idx on objective_link (tenant_id, to_code) where status in ('proposed', 'checked');
create index if not exists objective_link_run_idx on objective_link (run_id);
comment on table objective_link is 'The web of objectives (ADR 0223): needs / helps / same idea, proposed then checked by someone else; every row traces to its flow_run.';

-- No objective needs itself, however long the way round (standing needs links only).
create or replace function internal.objective_link_no_circle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'needs' or new.status not in ('proposed', 'checked') then
    return null;
  end if;
  if exists (
    with recursive before(code) as (
      select new.to_code
      union
      select l.to_code from objective_link l join before b
        on l.tenant_id = new.tenant_id and l.from_code = b.code and l.kind = 'needs' and l.status in ('proposed', 'checked')
    ) select 1 from before where code = new.from_code
  ) then
    raise exception 'objective % would need itself through %', new.from_code, new.to_code
      using errcode = 'check_violation';
  end if;
  return null;
end $$;

drop trigger if exists objective_link_no_circle on objective_link;
create constraint trigger objective_link_no_circle after insert or update on objective_link
  for each row execute function internal.objective_link_no_circle();

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'objective_link', null, null, null, 'school_wide', 'the web of objectives: one objective needs, helps or is the same idea as another')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert, update on objective_link to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on objective_link to app_web;
    revoke insert, update, delete, truncate on objective_link from app_web;
  end if;
end $$;

select internal.apply_conventions();
