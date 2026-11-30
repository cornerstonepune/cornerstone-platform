-- ADR 0125, gate 0 of the Grades 1-4 map (brief docs/loop/notes/g1-g4-consolidation-brief.md, sections 4, 5, 7).
-- Additive only: new columns, two widened lists, guards, one view. No curriculum row is written or changed. Runs twice.
-- The guards on objectives and their links are on only for a (band, topic) in config `rebuild.topics` (seeded empty)
-- whose band is in `rebuild.bands` (Grades 1-4): today's rows break the rules, so a guard that is always on would break
-- the seed, CI and educators' edits. The skill retirement guard is always on: no skill is retired before this migration.

-- 1. Columns -----------------------------------------------------------------------------------------------------
alter table learning_objective
  add column if not exists replaced_by     text,
  add column if not exists retire_reason   text,
  add column if not exists proposal_id     uuid references curriculum_proposal(id),
  add column if not exists educator_seen_by uuid references staff(id);
alter table registry_skill
  add column if not exists replaced_by   text,
  add column if not exists retire_reason text;
alter table objective_statement add column if not exists reason text,
  add column if not exists educator_seen_by uuid references staff(id);
alter table misconception add column if not exists mending_activity text;
alter table learning_objective_skill add column if not exists educator_seen_by uuid references staff(id);
alter table activity_objective add column if not exists educator_seen_by uuid references staff(id);
alter table skill add column if not exists lo_seen_by uuid references staff(id);
alter table curriculum_proposal add column if not exists written_as text;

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
comment on column learning_objective.educator_seen_by is 'ADR 0125: the person who made the row as it now stands, or null when no person did. Set by the database from the person making the change, only through the website''s or the engine''s own login role (internal.changing_person), never by the caller.';
comment on column learning_objective_skill.educator_seen_by is 'ADR 0125: the person who made the link as it now stands, as on learning_objective.';
comment on column activity_objective.educator_seen_by is 'ADR 0125: the person who made the link as it now stands, as on learning_objective.';
comment on column objective_statement.educator_seen_by is 'ADR 0125: the person who made the link as it now stands, as on learning_objective.';
comment on column skill.lo_seen_by is 'ADR 0125: the person who set lo_code as it now stands, as learning_objective.educator_seen_by.';
comment on column curriculum_proposal.written_as is 'ADR 0125: the login role that wrote the row (session_user), set by the database. Only a proposal written through the website''s or the engine''s own role vouches for a row on a rebuilt topic.';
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
-- The person making this change: the staff the engine names (app.changed_by) or the website signed in, only when the
-- session logged in as one of those two roles (ADR 0046). The owner or a superuser (a migration, a script, a chat session)
-- names no person, whatever it sets; SET ROLE leaves session_user.
create or replace function internal.changing_person(p_tenant uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id from staff s
   where session_user::text in ('app_web', 'app_engine') and s.tenant_id = p_tenant and s.active
     and s.id::text = coalesce(lower(substring(current_setting('app.changed_by', true) from 'staff:([0-9A-Fa-f-]{36})')),
                               public.signed_in_staff()::text)
$$;

-- 'on' when the guards hold for an objective of this band and topic (the band in rebuild.bands, the pair in
-- rebuild.topics), 'band' when only its band is in rebuild.bands, null otherwise: K1 and K2 are never in rebuild.bands.
create or replace function internal.rebuild_state(p_tenant uuid, p_band text, p_topic text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when c.value @> jsonb_build_array(jsonb_build_object('band', p_band, 'topic', p_topic)) then 'on' else 'band' end
  from config b left join config c on c.tenant_id = b.tenant_id and c.key = 'rebuild.topics'
  where b.tenant_id = p_tenant and b.key = 'rebuild.bands' and b.value ? p_band
$$;
create or replace function internal.lo_state(p_tenant uuid, p_lo text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.rebuild_state(tenant_id, band, topic_code) from learning_objective where tenant_id = p_tenant and code = p_lo
$$;

-- Who wrote a proposal, as the database saw them log in: only a proposal written through a service's own role vouches.
create or replace function internal.proposal_written_as() returns trigger
language plpgsql set search_path = public, pg_temp as $$ begin new.written_as := session_user; return new; end $$;

-- Whether a passed proposal vouches for this one row (as jsonb): the original, written through a service's role, of
-- the row's kind and naming it; a maker and a different checker (or a person's yes); its newest row a pass; no other
-- row of the table carrying it. No kind makes a framework line or a question set's objective yet: a person only.
create or replace function internal.vouches(p_table text, r jsonb) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p.written_as in ('app_web', 'app_engine') and p.about is null and btrim(p.proposer) <> ''
       and (btrim(p.validator) not in ('', btrim(p.proposer))
            or exists (select 1 from curriculum_proposal y where y.about = p.id and y.status = 'approved'
                        and y.staff_id is not null and y.written_as in ('app_web', 'app_engine')))
       and (select d.status from curriculum_proposal d where d.id = p.id or d.about = p.id
             order by d.created_at desc, d.about is null limit 1) in ('auto_passed', 'approved', 'applied')
       and case p_table
         when 'learning_objective' then p.kind = 'objective'
           and (p.proposal->>'objective_code' = r->>'code' or p.proposal->>'objective_text' = r->>'title')
           and not exists (select 1 from learning_objective o where o.proposal_id = p.id and o.code <> r->>'code')
         when 'learning_objective_skill' then p.kind = 'lo_skill' and p.subject_code = r->>'lo_code'
           and p.proposal->'skills'->>0 = r->>'skill_code'
           and not exists (select 1 from learning_objective_skill o where o.proposal_id = p.id
                            and (o.lo_code, o.skill_code) <> (r->>'lo_code', r->>'skill_code'))
         when 'activity_objective' then p.kind = 'objective' and p.subject_code = r->>'activity_code'
           and (p.proposal->>'objective_code' = r->>'lo_code'
                or exists (select 1 from learning_objective o where o.tenant_id = p.tenant_id and o.code = r->>'lo_code'
                            and o.title = p.proposal->>'objective_text'))
           and not exists (select 1 from activity_objective o where o.proposal_id = p.id
                            and (o.activity_code, o.lo_code) <> (r->>'activity_code', r->>'lo_code'))
         else false
       end
    from curriculum_proposal p where p.id = (r->>'proposal_id')::uuid and p.tenant_id = (r->>'tenant_id')::uuid), false)
$$;

create or replace function internal.objective_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  person uuid := internal.changing_person(coalesce(new.tenant_id, old.tenant_id));
  was text := case when tg_op <> 'INSERT' then internal.rebuild_state(old.tenant_id, old.band, old.topic_code) end;
  now text; changed boolean;
begin
  if tg_op = 'DELETE' then
    if was = 'on' then
      raise exception 'retire_instead: % is on a rebuilt topic; retire it with a pointer or a reason (ADR 0125)', old.code;
    end if;
    return old;
  end if;
  now := internal.rebuild_state(new.tenant_id, new.band, new.topic_code);
  changed := tg_op = 'INSERT' or (to_jsonb(new) - '{updated_at,educator_seen_by}'::text[])
                                  is distinct from (to_jsonb(old) - '{updated_at,educator_seen_by}'::text[]);
  -- who made the row as it now stands: kept through a write that changes nothing, never the caller's word
  new.educator_seen_by := case when changed then person else coalesce(person, old.educator_seen_by) end;
  if 'on' not in (coalesce(now, ''), coalesce(was, '')) then
    return new;
  end if;
  if new.topic_code is null then
    raise exception 'no_topic: % is on a rebuilt topic and keeps a topic (ADR 0125)', new.code;
  end if;
  if new.subject_code is null then
    raise exception 'no_subject: % is on a rebuilt topic and keeps a subject (ADR 0125)', new.code;
  end if;
  if exists (select 1 from topic tp where tp.tenant_id = new.tenant_id and tp.code = new.topic_code
              and tp.subject_code is distinct from new.subject_code) then
    raise exception 'subject_not_topics: % is of subject %, its topic % is not (ADR 0125)', new.code, new.subject_code, new.topic_code;
  end if;
  if new.retired and new.replaced_by is null and new.retire_reason is null then
    raise exception 'retired_without_pointer_or_reason: % (ADR 0125)', new.code;
  end if;
  -- with no person, a change brings a new passed proposal of its own: an old one vouches for the old row only
  if person is null and changed and (not internal.vouches('learning_objective', to_jsonb(new))
                                     or (tg_op = 'UPDATE' and new.proposal_id is not distinct from old.proposal_id)) then
    raise exception 'no_maker_and_checker: % on a rebuilt topic needs a passed proposal of its own or a person''s edit (ADR 0125)', new.code;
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
  if internal.rebuild_state(lo.tenant_id, lo.band, lo.topic_code) = 'on'
     and exists (select 1 from learning_objective_skill h where h.tenant_id = new.tenant_id and h.lo_code = new.lo_code
                  and h.skill_code <> new.skill_code and not (tg_op = 'UPDATE' and h.skill_code = old.skill_code)) then
    raise exception 'second_home: % on a rebuilt topic already has a home skill (ADR 0125)', new.lo_code;
  end if;
  return new;
end $$;

-- A link to an objective on a rebuilt topic (home skill, framework line, activity, question set) is made, changed or
-- removed by a person, or made or changed with a passed proposal of its own; who made it is kept, as on the objective.
create or replace function internal.link_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  seen text := case tg_table_name when 'skill' then 'lo_seen_by' else 'educator_seen_by' end;
  r jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  t uuid := coalesce(r, o)->>'tenant_id';
  person uuid := internal.changing_person(t);
  changed boolean := case when tg_table_name = 'skill' then r->'lo_code' is distinct from o->'lo_code'
                          else (r - 'updated_at' - seen) is distinct from (o - 'updated_at' - seen) end;
begin
  if tg_op = 'DELETE' then
    if changed and person is null and 'on' = internal.lo_state(t, o->>'lo_code') then
      raise exception 'no_maker_and_checker: removing a % row of % on a rebuilt topic is a person''s edit (ADR 0125)', tg_table_name, o->>'lo_code';
    end if;
    return old;
  end if;
  new := jsonb_populate_record(new, jsonb_build_object(seen, case when changed then person::text else coalesce(person::text, o->>seen) end));
  if changed and person is null
     and 'on' in (coalesce(internal.lo_state(t, o->>'lo_code'), ''), coalesce(internal.lo_state(t, r->>'lo_code'), ''))
     and (not internal.vouches(tg_table_name, r) or (r->>'proposal_id') is not distinct from (o->>'proposal_id')) then
    raise exception 'no_maker_and_checker: a % row of % on a rebuilt topic needs a passed proposal of its own or a person''s edit (ADR 0125)', tg_table_name, r->>'lo_code';
  end if;
  return new;
end $$;

-- No live academic objective on a rebuilt topic ends a transaction with no home skill (scoreboard H3).
create or replace function internal.objective_has_a_home() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r jsonb := to_jsonb(case when tg_table_name = 'learning_objective' then new else old end);
  t uuid := r->>'tenant_id';
  c text := coalesce(r->>'lo_code', r->>'code');
begin
  if exists (select 1 from learning_objective lo where lo.tenant_id = t and lo.code = c and lo.kind = 'academic'
              and not lo.retired and internal.rebuild_state(t, lo.band, lo.topic_code) = 'on')
     and not exists (select 1 from learning_objective_skill h where h.tenant_id = t and h.lo_code = c) then
    raise exception 'no_home: % on a rebuilt topic would be left with no home skill (ADR 0125)', c;
  end if;
  return null;
end $$;

-- What stops a (band, topic) being switched on: a live objective there with no home or two, no subject or not its topic's,
-- and any row there (objective or link) with neither a proposal of its own nor a person. Scoreboard V1 counts the last.
create or replace function internal.unclean(p_tenant uuid, p_band text, p_topic text)
returns table (row_key text, problem text)
language sql stable security definer set search_path = public, pg_temp as $$
  with lo as (select * from learning_objective where tenant_id = p_tenant and band = p_band and topic_code = p_topic)
  select lo.code, v.p from lo, lateral (values
    (case when lo.kind = 'academic' and not lo.retired then
       case (select count(*) from learning_objective_skill h where h.tenant_id = p_tenant and h.lo_code = lo.code)
         when 0 then 'no home' when 1 then null else 'two homes' end end),
    (case when lo.subject_code is null then 'no subject'
          when exists (select 1 from topic tp where tp.tenant_id = p_tenant and tp.code = lo.topic_code
                        and tp.subject_code <> lo.subject_code) then 'another subject than its topic''s' end),
    (case when lo.educator_seen_by is null and not internal.vouches('learning_objective', to_jsonb(lo))
          then 'no maker and checker or person' end)) v(p)
  where v.p is not null
  union all
  select 'learning_objective_skill ' || x.lo_code || ' ' || x.skill_code, 'no maker and checker or person'
  from learning_objective_skill x join lo on x.tenant_id = p_tenant and x.lo_code = lo.code
  where x.educator_seen_by is null and not internal.vouches('learning_objective_skill', to_jsonb(x))
  union all
  select 'activity_objective ' || x.activity_code || ' ' || x.lo_code, 'no maker and checker or person'
  from activity_objective x join lo on x.tenant_id = p_tenant and x.lo_code = lo.code
  where x.educator_seen_by is null and not internal.vouches('activity_objective', to_jsonb(x))
  union all
  select 'objective_statement ' || x.lo_code || ' ' || x.statement_code, 'no maker and checker or person'
  from objective_statement x join lo on x.tenant_id = p_tenant and x.lo_code = lo.code where x.educator_seen_by is null
  union all
  select 'skill ' || x.code, 'no maker and checker or person'
  from skill x join lo on x.tenant_id = p_tenant and x.lo_code = lo.code where x.lo_seen_by is null
$$;

-- The (band, topic) pairs a rebuild.bands and a rebuild.topics value switch on.
create or replace function internal.rebuild_pairs(p_bands jsonb, p_topics jsonb) returns table (band text, topic text)
language sql immutable set search_path = public, pg_temp as $$
  select e->>'band', e->>'topic'
  from jsonb_array_elements(case when jsonb_typeof(p_topics) = 'array' then p_topics else '[]' end) e
  where jsonb_typeof(p_bands) = 'array' and p_bands ? (e->>'band')
$$;

-- A pair is switched on only when nothing there is unclean, and off (an entry removed, a band changed, a row deleted)
-- only by a person: guards never go off silently.
create or replace function internal.rebuild_switch_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t uuid := coalesce(new.tenant_id, old.tenant_id);
  b0 jsonb := (select value from config where tenant_id = t and key = 'rebuild.bands');
  p0 jsonb := (select value from config where tenant_id = t and key = 'rebuild.topics');
  b1 jsonb := b0; p1 jsonb := p0;
  bad text;
begin
  if old.key = 'rebuild.bands' then b1 := null; elsif old.key = 'rebuild.topics' then p1 := null; end if;
  if new.key = 'rebuild.bands' then b1 := new.value; elsif new.key = 'rebuild.topics' then p1 := new.value; end if;
  if exists (select * from internal.rebuild_pairs(b0, p0) except select * from internal.rebuild_pairs(b1, p1))
     and internal.changing_person(t) is null then
    raise exception 'switch_off_needs_person: turning a rebuilt topic''s guards off is a person''s edit (ADR 0125)';
  end if;
  select string_agg(format('%s/%s %s: %s', n.band, n.topic, u.row_key, u.problem), '; ') into bad
  from (select * from internal.rebuild_pairs(b1, p1) except select * from internal.rebuild_pairs(b0, p0)) n,
       internal.unclean(t, n.band, n.topic) u;
  if bad is not null then
    raise exception 'switch_on_dirty: % (ADR 0125)', left(bad, 2000);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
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
drop trigger if exists learning_objective_skill_link_guard on learning_objective_skill;
create trigger learning_objective_skill_link_guard before insert or update or delete on learning_objective_skill
  for each row execute function internal.link_guard();
drop trigger if exists activity_objective_link_guard on activity_objective;
create trigger activity_objective_link_guard before insert or update or delete on activity_objective
  for each row execute function internal.link_guard();
drop trigger if exists objective_statement_link_guard on objective_statement;
create trigger objective_statement_link_guard before insert or update or delete on objective_statement
  for each row execute function internal.link_guard();
drop trigger if exists skill_lo_link_guard on skill;
create trigger skill_lo_link_guard before insert or update of lo_code, lo_seen_by or delete on skill
  for each row execute function internal.link_guard();
drop trigger if exists learning_objective_has_a_home on learning_objective;
create constraint trigger learning_objective_has_a_home after insert or update on learning_objective
  deferrable initially deferred for each row execute function internal.objective_has_a_home();
drop trigger if exists learning_objective_skill_leaves_a_home on learning_objective_skill;
create constraint trigger learning_objective_skill_leaves_a_home after update or delete on learning_objective_skill
  deferrable initially deferred for each row execute function internal.objective_has_a_home();
drop trigger if exists curriculum_proposal_written_as on curriculum_proposal;
create trigger curriculum_proposal_written_as before insert on curriculum_proposal
  for each row execute function internal.proposal_written_as();
drop trigger if exists config_rebuild_switch_guard on config;
create trigger config_rebuild_switch_guard before insert or update or delete on config
  for each row execute function internal.rebuild_switch_guard();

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
