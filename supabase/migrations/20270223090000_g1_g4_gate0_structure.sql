-- ADR 0125, gate 0 of the Grades 1-4 map (brief docs/loop/notes/g1-g4-consolidation-brief.md, sections 4, 5, 7).
-- Additive only: new columns, two widened lists, guards, one view. No curriculum row is written or changed.
-- The guards on objectives are on only for a (band, topic) in config `rebuild.topics` (seeded empty) whose band is in
-- `rebuild.bands` (Grades 1-4): today's rows break the rules, so a guard that is always on would break the seed, CI
-- and educators' edits. The skill retirement guard is always on: no skill is retired before this migration.
-- Written to run twice.

-- 1. Columns -----------------------------------------------------------------------------------------------------
alter table learning_objective
  add column if not exists replaced_by     text,
  add column if not exists retire_reason   text,
  add column if not exists proposal_id     uuid references curriculum_proposal(id),
  add column if not exists educator_seen_by uuid references staff(id);
alter table registry_skill
  add column if not exists replaced_by   text,
  add column if not exists retire_reason text;
alter table objective_statement add column if not exists reason text;
alter table misconception add column if not exists mending_activity text;

do $$
begin
  if not exists (select from pg_constraint where conname = 'learning_objective_replaced_by_fkey') then
    alter table learning_objective add constraint learning_objective_replaced_by_fkey
      foreign key (tenant_id, replaced_by) references learning_objective (tenant_id, code);
    alter table learning_objective add constraint learning_objective_retire_shape
      check (replaced_by is distinct from code and btrim(retire_reason) <> '');
    alter table registry_skill add constraint registry_skill_replaced_by_fkey
      foreign key (tenant_id, replaced_by) references registry_skill (tenant_id, code);
    alter table registry_skill add constraint registry_skill_retire_shape
      check (replaced_by is distinct from code and btrim(retire_reason) <> ''
             and (replaced_by is null or retire_reason is not null));
    alter table misconception add constraint misconception_mending_activity_fkey
      foreign key (tenant_id, mending_activity) references activity (tenant_id, code);
    alter table objective_statement add constraint objective_statement_none_says_why
      check (relation <> 'none' or coalesce(btrim(reason), '') <> '');
  end if;
end $$;
create index if not exists learning_objective_replaced_by_idx on learning_objective (tenant_id, replaced_by);
create index if not exists registry_skill_replaced_by_idx on registry_skill (tenant_id, replaced_by);

comment on column learning_objective.replaced_by is 'ADR 0125: the objective a retired one moved to (its new home); null when it retired for a reason alone.';
comment on column learning_objective.retire_reason is 'ADR 0125: why the objective retired, in words; with replaced_by, or alone when nothing replaces it.';
comment on column learning_objective.proposal_id is 'ADR 0125: the proposal the row came from. Its proposer is the station version that made it, its validator the checker, its status whether the checker passed it.';
comment on column learning_objective.educator_seen_by is 'ADR 0125: the last person who edited the row. Set by the database from the person making the change (app.changed_by, or who is signed in), never by the caller.';
comment on column registry_skill.replaced_by is 'ADR 0125: the skill a retired one moved to; a child''s evidence on the old code is read through it. A skill with a pointer or a reason is retired.';
comment on column registry_skill.retire_reason is 'ADR 0125: why the skill retired; a retirement always has one, and a pointer as well when evidence or another skill leads to it.';
comment on column objective_statement.reason is 'ADR 0125: why, in words; required for relation none (the objective has no line under this statement).';
comment on column misconception.mending_activity is 'ADR 0125: the activity that mends this mistake.';

-- the relation list gains prepares and none, added to the list as it stands (as CP-48 did)
do $$
declare
  d text;
  w text;
begin
  d := pg_get_constraintdef((select oid from pg_constraint
                             where conrelid = 'objective_statement'::regclass and conname = 'objective_statement_relation_check'));
  if position('ARRAY[' in d) = 0 then
    raise exception 'ADR 0125: objective_statement_relation_check is not a list: %', d;
  end if;
  foreach w in array array['prepares', 'none'] loop
    if position(quote_literal(w) in d) = 0 then
      d := regexp_replace(d, 'ARRAY\[', format('ARRAY[%L::text, ', w));
    end if;
  end loop;
  alter table objective_statement drop constraint objective_statement_relation_check;
  execute format('alter table objective_statement add constraint objective_statement_relation_check %s', d);
end $$;

-- 2. Guards ------------------------------------------------------------------------------------------------------
-- The person making this change, as change_log finds them (internal.change_kept): app.changed_by, or who is signed in.
create or replace function internal.changing_person() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select s.id from staff s
      where s.id::text = lower(substring(current_setting('app.changed_by', true) from 'staff:([0-9A-Fa-f-]{36})'))),
    public.signed_in_staff())
$$;

-- Whether the guards hold for an objective of this band and topic: the band is in rebuild.bands and the pair is in
-- rebuild.topics. K1 and K2 are never in rebuild.bands, so no entry of the list reaches them.
create or replace function internal.rebuilt(p_tenant uuid, p_band text, p_topic text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_topic is not null
     and exists (select 1 from config b where b.tenant_id = p_tenant and b.key = 'rebuild.bands'
                  and b.value ? p_band)
     and exists (select 1 from config c where c.tenant_id = p_tenant and c.key = 'rebuild.topics'
                  and c.value @> jsonb_build_array(jsonb_build_object('band', p_band, 'topic', p_topic)))
$$;

create or replace function internal.objective_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  person uuid := internal.changing_person();
  passed boolean;
begin
  if tg_op = 'DELETE' then
    if internal.rebuilt(old.tenant_id, old.band, old.topic_code) then
      raise exception 'retire_instead: % is on a rebuilt topic; retire it with a pointer or a reason (ADR 0125)', old.code;
    end if;
    return old;
  end if;
  if not (internal.rebuilt(new.tenant_id, new.band, new.topic_code)
          or (tg_op = 'UPDATE' and internal.rebuilt(old.tenant_id, old.band, old.topic_code))) then
    return new;
  end if;
  new.educator_seen_by := coalesce(person, case when tg_op = 'UPDATE' then old.educator_seen_by end);
  if new.topic_code is null then
    raise exception 'no_topic: % is on a rebuilt topic and keeps a topic (ADR 0125)', new.code;
  end if;
  if new.subject_code is null then
    raise exception 'no_subject: % is on a rebuilt topic and keeps a subject (ADR 0125)', new.code;
  end if;
  if new.retired and new.replaced_by is null and new.retire_reason is null then
    raise exception 'retired_without_pointer_or_reason: % (ADR 0125)', new.code;
  end if;
  if person is null then
    select p.status in ('auto_passed', 'approved', 'applied') and btrim(p.proposer) <> '' and btrim(p.validator) <> ''
      into passed from curriculum_proposal p where p.id = new.proposal_id;
    -- an update by no person must bring a new passed proposal: an old one vouches for the old words only
    if tg_op = 'UPDATE' and new.proposal_id is not distinct from old.proposal_id
       and (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      passed := false;
    end if;
    if not coalesce(passed, false) then
      raise exception 'no_maker_and_checker: % on a rebuilt topic needs a passed proposal or a person''s edit (ADR 0125)', new.code;
    end if;
  end if;
  if (select count(*) from learning_objective_skill h where h.tenant_id = new.tenant_id and h.lo_code = new.code) > 1 then
    raise exception 'second_home: % on a rebuilt topic has more than one home skill (ADR 0125)', new.code;
  end if;
  return new;
end $$;

create or replace function internal.home_skill_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lo learning_objective;
begin
  -- the objective's row is locked first, so two homes written at once are counted one after the other
  select * into lo from learning_objective where tenant_id = new.tenant_id and code = new.lo_code for update;
  if internal.rebuilt(lo.tenant_id, lo.band, lo.topic_code)
     and exists (select 1 from learning_objective_skill h where h.tenant_id = new.tenant_id and h.lo_code = new.lo_code
                  and h.skill_code <> new.skill_code) then
    raise exception 'second_home: % on a rebuilt topic already has a home skill (ADR 0125)', new.lo_code;
  end if;
  return new;
end $$;

-- A retired skill (a pointer or a reason) leaves no child's evidence without a home: a skill with evidence, or one
-- another skill points to, retires only with a pointer, and a pointer leads to a live skill. So every chain of
-- pointers ends at a live skill. Always on: until this migration no skill could be retired.
create or replace function internal.skill_retire_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.retire_reason is null then
    return new;
  end if;
  if new.replaced_by is not null and exists (select 1 from registry_skill s where s.tenant_id = new.tenant_id
                                               and s.code = new.replaced_by and s.retire_reason is not null) then
    raise exception 'points_at_retired: % points at %, itself retired (ADR 0125)', new.code, new.replaced_by;
  end if;
  if new.replaced_by is null
     and (exists (select 1 from evidence_event e where e.tenant_id = new.tenant_id and e.skill_code = new.code)
          or exists (select 1 from registry_skill s where s.tenant_id = new.tenant_id and s.replaced_by = new.code)) then
    raise exception 'orphans_evidence: % has evidence, or a skill moved to it; it retires only with a pointer (ADR 0125)', new.code;
  end if;
  return new;
end $$;

drop trigger if exists learning_objective_guard on learning_objective;
create trigger learning_objective_guard before insert or update or delete on learning_objective
  for each row execute function internal.objective_guard();
drop trigger if exists learning_objective_skill_guard on learning_objective_skill;
create trigger learning_objective_skill_guard before insert or update on learning_objective_skill
  for each row execute function internal.home_skill_guard();
drop trigger if exists registry_skill_retire_guard on registry_skill;
create trigger registry_skill_retire_guard before insert or update of replaced_by, retire_reason on registry_skill
  for each row execute function internal.skill_retire_guard();

-- 3. The one table: one row per live academic Grade 1-4 objective, each fact read from the table that owns it --------
create or replace view one_table with (security_invoker = true) as
select lo.tenant_id, lo.code as lo_code, lo.band, lo.subject_code, lo.topic_code, lo.ord, lo.title,
       coalesce((select array_agg(h.skill_code order by h.skill_code) from learning_objective_skill h
                  where h.tenant_id = lo.tenant_id and h.lo_code = lo.code), '{}') as skills,
       coalesce((select jsonb_agg(jsonb_build_object('framework', s.framework_code, 'statement', s.statement_code,
                                                     'relation', s.relation, 'reason', s.reason, 'source', s.source)
                                  order by s.framework_code, s.statement_code)
                  from objective_statement s where s.tenant_id = lo.tenant_id and s.lo_code = lo.code), '[]') as statements,
       coalesce((select array_agg(a.activity_code order by a.activity_code) from activity_objective a
                  where a.tenant_id = lo.tenant_id and a.lo_code = lo.code), '{}') as activities,
       coalesce((select array_agg(q.code order by q.code) from skill q
                  where q.tenant_id = lo.tenant_id and q.lo_code = lo.code), '{}') as question_sets,
       coalesce((select jsonb_agg(jsonb_build_object('mistake', m.code, 'op', m.op, 'mending_activity', m.mending_activity)
                                  order by m.code, m.op)
                  from misconception m join learning_objective_skill h
                    on h.tenant_id = m.tenant_id and h.skill_code = m.skill_code
                 where h.tenant_id = lo.tenant_id and h.lo_code = lo.code), '[]') as mistakes,
       lo.source, lo.proposal_id, p.proposer as maker, p.validator as checker, p.status as checked,
       lo.educator_seen_by
from learning_objective lo
left join curriculum_proposal p on p.id = lo.proposal_id
where lo.kind = 'academic' and not lo.retired
  and exists (select 1 from config b where b.tenant_id = lo.tenant_id and b.key = 'rebuild.bands' and b.value ? lo.band);
comment on view one_table is 'ADR 0125: the Grades 1-4 objective''s card, one row per live academic objective of a band in rebuild.bands; every fact is read from the table that owns it, nothing is copied.';

do $$
begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on one_table to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on one_table to app_web;
  end if;
end $$;

select internal.apply_conventions();
