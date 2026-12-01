-- ADR 0125, gate 0 of the Grades 1-4 map, to the model of ADRs 0126-0128: an objective's home is its topic; it has an NCF
-- competency or 'none' with a reason, and a source it can name. Additive only: new columns, widened lists, guards, one view. No curriculum row is written or changed. Runs twice.
-- The guards on objectives and their links are on only for a (band, topic) in config `rebuild.topics` (seeded empty)
-- whose band is in `rebuild.bands` (Grades 1-4): today's rows break the rules, so a guard that is always on would break
-- the seed, CI and educators' edits. The skill retirement guard is always on: no skill is retired before this migration.

-- 1. Columns -----------------------------------------------------------------------------------------------------
alter table learning_objective
  add column if not exists replaced_by     text,
  add column if not exists retire_reason   text,
  add column if not exists proposal_id     uuid references curriculum_proposal(id),
  add column if not exists educator_seen_by uuid references staff(id),
  add column if not exists no_source       boolean not null default false;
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
    alter table learning_objective add constraint learning_objective_no_source_has_no_line
      check (not no_source or coalesce(btrim(source_text), '') = '');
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
comment on column learning_objective.no_source is 'ADR 0125, 0128: true when the system made the objective with no source (no school line, no published outcome). Its own column because source says who made the row and the engine''s edit sets it to person.';
comment on column registry_skill.replaced_by is 'ADR 0125: the skill a retired one moved to; a child''s evidence on the old code is read through it. A skill with a pointer or a reason is retired.';
comment on column registry_skill.retire_reason is 'ADR 0125: why the skill retired; a retirement always has one, and a pointer as well when evidence or another skill leads to it.';
comment on column objective_statement.reason is 'ADR 0125: why, in words; required for relation none (the objective has no line under this statement).';
comment on column misconception.mending_activity is 'ADR 0125: the activity that mends this mistake.';

-- the relation list gains prepares and none, and the proposal kinds lo_statement (a framework line the place station
-- writes), each added to the list as it stands (as CP-48 did)
do $$
declare
  c record;
  d text;
  w text;
begin
  for c in select * from (values ('objective_statement', 'objective_statement_relation_check', array['prepares', 'none']),
                                 ('curriculum_proposal', 'curriculum_proposal_kind_check', array['lo_statement'])) v(tbl, con, words) loop
    d := pg_get_constraintdef((select oid from pg_constraint where conrelid = c.tbl::regclass and conname = c.con));
    if position('ARRAY[' in d) = 0 then
      raise exception 'ADR 0125: % is not a list: %', c.con, d;
    end if;
    foreach w in array c.words loop
      if position(quote_literal(w) in d) = 0 then
        d := regexp_replace(d, 'ARRAY\[', format('ARRAY[%L::text, ', w));
      end if;
    end loop;
    execute format('alter table %I drop constraint %I', c.tbl, c.con);
    execute format('alter table %I add constraint %I %s', c.tbl, c.con, d);
  end loop;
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

-- True when the guards hold for an objective taught in these bands (its band and its also_bands) on this topic: one of
-- them is in rebuild.bands and its (band, topic) in rebuild.topics. K1 and K2 are never in rebuild.bands.
create or replace function internal.rebuild_on(p_tenant uuid, p_bands text[], p_topic text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(bool_or(c.value @> jsonb_build_array(jsonb_build_object('band', g, 'topic', p_topic))), false)
  from config b join config c on c.tenant_id = b.tenant_id and c.key = 'rebuild.topics', unnest(p_bands) g
  where b.tenant_id = p_tenant and b.key = 'rebuild.bands' and b.value ? g
$$;
create or replace function internal.lo_on(p_tenant uuid, p_lo text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select internal.rebuild_on(tenant_id, band || also_bands, topic_code) from learning_objective
                    where tenant_id = p_tenant and code = p_lo), false)
$$;

drop view if exists one_table;
drop function if exists internal.objective_lines(uuid, text);
-- An objective's competency lines: its rows under the NCF framework (config rebuild.competency_framework, by code, so a
-- framework added later with rows of kind competency is never one), each an NCF competency (not 'none') or a 'none'
-- row with its reason. Exactly one is the rule (ADR 0126).
create or replace function internal.competency_lines(p_tenant uuid, p_lo text)
returns table (statement_code text, relation text, reason text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.statement_code, s.relation, s.reason from objective_statement s
   where s.tenant_id = p_tenant and s.lo_code = p_lo
     and s.framework_code = (select value #>> '{}' from config
                              where tenant_id = p_tenant and key = 'rebuild.competency_framework')
     and (s.relation = 'none' or exists (select 1 from framework_statement f where f.tenant_id = s.tenant_id
            and f.framework_code = s.framework_code and f.code = s.statement_code and f.kind = 'competency'))
$$;

-- An objective's competency line (its NCF competency, or the reason it has none), how many it has, and the source it
-- names (the school's line, a published outcome, or that the system made it with no source), as the sheet shows them;
-- null when missing.
create or replace function internal.objective_lines(p_tenant uuid, p_lo text)
returns table (competency text, competency_reason text, source text, competency_count int)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    (select string_agg(c.statement_code, ', ' order by c.statement_code) from internal.competency_lines(p_tenant, p_lo) c
      where c.relation <> 'none'),
    (select string_agg(c.reason, '; ' order by c.statement_code) from internal.competency_lines(p_tenant, p_lo) c
      where c.relation = 'none'),
    coalesce('school line: ' || nullif(btrim(lo.source_text), ''),
             (select 'published outcome: ' || string_agg(s.framework_code || ' ' || s.statement_code, ', '
                                                         order by s.framework_code, s.statement_code)
                from objective_statement s
                join framework w on w.tenant_id = s.tenant_id and w.code = s.framework_code and w.kind <> 'school'
                join framework_statement f on f.tenant_id = s.tenant_id and f.framework_code = s.framework_code
                 and f.code = s.statement_code and f.kind in ('learning_outcome', 'learning_objective')
               where s.tenant_id = p_tenant and s.lo_code = p_lo and s.relation <> 'none'),
             case when lo.no_source then 'made by the system, no source' end),
    (select count(*)::int from internal.competency_lines(p_tenant, p_lo))
  from learning_objective lo where lo.tenant_id = p_tenant and lo.code = p_lo
$$;

-- Who wrote a proposal, as the database saw them log in: only a proposal written through a service's own role vouches.
create or replace function internal.proposal_written_as() returns trigger
language plpgsql set search_path = public, pg_temp as $$ begin new.written_as := session_user; return new; end $$;

-- The fields of an objective a checker sees, all of which its proposal carries in proposal->'row' (ADR 0125).
create or replace function internal.objective_fields() returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select '{code,title,subject_code,topic_code,band,also_bands,kind,source_text,no_source}'::text[]
$$;

-- Whether a passed proposal vouches for this one row (as jsonb): the original, written through a service's role, of
-- the row's kind and naming it (an objective whole, as its checker saw it); a maker and a different checker (or a
-- person's yes); its newest row a pass; no other row of the table carrying it. No kind makes a question set's
-- objective yet: a person only.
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
           and jsonb_typeof(p.proposal->'row') = 'object' and p.proposal->'row' ?& internal.objective_fields()
           and (select bool_and(p.proposal->'row'->f = r->f) from unnest(internal.objective_fields()) f)
           and not exists (select 1 from learning_objective o where o.proposal_id = p.id and o.code <> r->>'code')
         when 'learning_objective_skill' then p.kind = 'lo_skill' and p.subject_code = r->>'lo_code'
           and p.proposal->'skills'->>0 = r->>'skill_code'
           and not exists (select 1 from learning_objective_skill o where o.proposal_id = p.id
                            and (o.lo_code, o.skill_code) <> (r->>'lo_code', r->>'skill_code'))
         when 'activity_objective' then p.kind = 'objective' and p.subject_code = r->>'activity_code'
           -- the objective it names, by code, by words, or both, each as it is
           and coalesce(p.proposal->>'objective_code', '') || coalesce(p.proposal->>'objective_text', '') <> ''
           and coalesce(p.proposal->>'objective_code', '') in ('', r->>'lo_code')
           and (coalesce(p.proposal->>'objective_text', '') = ''
                or exists (select 1 from learning_objective o where o.tenant_id = p.tenant_id and o.code = r->>'lo_code'
                            and o.title = p.proposal->>'objective_text'))
           and not exists (select 1 from activity_objective o where o.proposal_id = p.id
                            and (o.activity_code, o.lo_code) <> (r->>'activity_code', r->>'lo_code'))
         when 'objective_statement' then p.kind = 'lo_statement' and p.subject_code = r->>'lo_code'
           and p.proposal->>'framework' = r->>'framework_code' and p.proposal->>'statement' = r->>'statement_code'
           and p.proposal->>'relation' = r->>'relation'
           and not exists (select 1 from objective_statement o where o.proposal_id = p.id
                            and (o.lo_code, o.framework_code, o.statement_code)
                                <> (r->>'lo_code', r->>'framework_code', r->>'statement_code'))
         else false
       end
    from curriculum_proposal p where p.id = (r->>'proposal_id')::uuid and p.tenant_id = (r->>'tenant_id')::uuid), false)
$$;

create or replace function internal.objective_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  person uuid := internal.changing_person(coalesce(new.tenant_id, old.tenant_id));
  was boolean := case when tg_op <> 'INSERT'
                      then internal.rebuild_on(old.tenant_id, old.band || old.also_bands, old.topic_code) else false end;
  now boolean; changed boolean;
begin
  if tg_op = 'DELETE' then
    if was then
      raise exception 'retire_instead: % is on a rebuilt topic; retire it with a pointer or a reason (ADR 0125)', old.code;
    end if;
    return old;
  end if;
  now := internal.rebuild_on(new.tenant_id, new.band || new.also_bands, new.topic_code);
  changed := tg_op = 'INSERT' or (to_jsonb(new) - '{updated_at,educator_seen_by}'::text[])
                                  is distinct from (to_jsonb(old) - '{updated_at,educator_seen_by}'::text[]);
  -- who made the row as it now stands: kept through a write that changes nothing, never the caller's word
  new.educator_seen_by := case when changed then person else coalesce(person, old.educator_seen_by) end;
  if not (now or was) then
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
  if now and not new.retired and new.kind <> 'academic' then
    raise exception 'not_academic: % is on a rebuilt topic and is of kind %, not academic (ADR 0125)', new.code, new.kind;
  end if;
  if new.retired and new.replaced_by is null and new.retire_reason is null then
    raise exception 'retired_without_pointer_or_reason: % (ADR 0125)', new.code;
  end if;
  -- with no person, a change brings a new passed proposal of its own: an old one vouches for the old row only
  if person is null and changed and (not internal.vouches('learning_objective', to_jsonb(new))
                                     or (tg_op = 'UPDATE' and new.proposal_id is not distinct from old.proposal_id)) then
    raise exception 'no_maker_and_checker: % on a rebuilt topic needs a passed proposal of its own or a person''s edit (ADR 0125)', new.code;
  end if;
  return new;
end $$;

-- A link to an objective on a rebuilt topic (old skill, framework line, activity, question set) is made, changed or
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
    if changed and person is null and internal.lo_on(t, o->>'lo_code') then
      raise exception 'no_maker_and_checker: removing a % row of % on a rebuilt topic is a person''s edit (ADR 0125)', tg_table_name, o->>'lo_code';
    end if;
    return old;
  end if;
  new := jsonb_populate_record(new, jsonb_build_object(seen, case when changed then person::text else coalesce(person::text, o->>seen) end));
  if changed and person is null
     and (internal.lo_on(t, o->>'lo_code') or internal.lo_on(t, r->>'lo_code'))
     and (not internal.vouches(tg_table_name, r) or (r->>'proposal_id') is not distinct from (o->>'proposal_id')) then
    raise exception 'no_maker_and_checker: a % row of % on a rebuilt topic needs a passed proposal of its own or a person''s edit (ADR 0125)', tg_table_name, r->>'lo_code';
  end if;
  return new;
end $$;

-- No live academic objective on a rebuilt topic ends a transaction without a competency line (an NCF competency, or a
-- 'none' row with its reason) or a source it can name (ADR 0126, 0128; scoreboard H8).
create or replace function internal.objective_is_whole() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r jsonb := to_jsonb(case when tg_table_name = 'learning_objective' then new else old end);
  t uuid := r->>'tenant_id';
  c text := coalesce(r->>'lo_code', r->>'code');
  l record;
begin
  if exists (select 1 from learning_objective lo where lo.tenant_id = t and lo.code = c and lo.kind = 'academic'
              and not lo.retired and internal.rebuild_on(t, lo.band || lo.also_bands, lo.topic_code)) then
    select * into l from internal.objective_lines(t, c);
    if l.competency_count > 1 then
      raise exception 'competency_lines: % on a rebuilt topic would have % NCF competency lines (competencies and ''none'' rows); it has exactly one (ADR 0126)', c, l.competency_count;
    end if;
    if l.competency_count = 0 then
      raise exception 'no_competency: % on a rebuilt topic would be left with no NCF competency and no ''none'' with a reason (ADR 0126)', c;
    end if;
    if l.source is null then
      raise exception 'no_source: % on a rebuilt topic would be left with no school line, no published outcome and no word that the system made it (ADR 0128)', c;
    end if;
  end if;
  return null;
end $$;

-- What stops a (band, topic) being switched on: a live objective taught there with no competency line, no source, no
-- subject or not its topic's, and any row there (objective or link) with neither a proposal of its own nor a person.
-- Scoreboard V1 counts the last.
create or replace function internal.unclean(p_tenant uuid, p_band text, p_topic text)
returns table (row_key text, problem text)
language sql stable security definer set search_path = public, pg_temp as $$
  with lo as (select * from learning_objective
               where tenant_id = p_tenant and topic_code = p_topic and p_band = any(band || also_bands))
  select lo.code, v.p from lo, internal.objective_lines(p_tenant, lo.code) l, lateral (values
    (case when not lo.retired and lo.kind <> 'academic' then 'not academic' end),
    (case when lo.kind = 'academic' and not lo.retired and l.competency_count = 0 then 'no competency line' end),
    (case when lo.kind = 'academic' and not lo.retired and l.competency_count > 1 then 'more than one competency line' end),
    (case when lo.kind = 'academic' and not lo.retired and l.source is null then 'no source' end),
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
  from objective_statement x join lo on x.tenant_id = p_tenant and x.lo_code = lo.code
  where x.educator_seen_by is null and not internal.vouches('objective_statement', to_jsonb(x))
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
  if tg_op <> 'INSERT' and old.key = 'rebuild.competency_framework'
     and (tg_op = 'DELETE' or new.value is distinct from old.value) and internal.changing_person(t) is null then
    raise exception 'switch_off_needs_person: which framework holds the competencies is a person''s edit (ADR 0125)';
  end if;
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
drop trigger if exists learning_objective_is_whole on learning_objective;
create constraint trigger learning_objective_is_whole after insert or update on learning_objective
  deferrable initially deferred for each row execute function internal.objective_is_whole();
drop trigger if exists objective_statement_leaves_whole on objective_statement;
create constraint trigger objective_statement_leaves_whole after update or delete on objective_statement
  deferrable initially deferred for each row execute function internal.objective_is_whole();
drop trigger if exists curriculum_proposal_written_as on curriculum_proposal;
create trigger curriculum_proposal_written_as before insert on curriculum_proposal
  for each row execute function internal.proposal_written_as();
drop trigger if exists config_rebuild_switch_guard on config;
create trigger config_rebuild_switch_guard before insert or update or delete on config
  for each row execute function internal.rebuild_switch_guard();

-- 3. The one table: one row per live academic Grade 1-4 objective, single values as columns, so the sheet is written
-- from it (ADR 0128); each fact read from the table that owns it ---------------------------------------------------
create or replace view one_table with (security_invoker = true) as
select lo.tenant_id, lo.code as lo_code, lo.title as wording, lo.band || lo.also_bands as bands,
       lo.subject_code as subject, lo.topic_code as topic, l.competency, l.competency_reason, l.source,
       p.proposer as maker, p.validator as checker, lo.educator_seen_by as seen_by,
       (select d.status from curriculum_proposal d where d.id = p.id or d.about = p.id
         order by d.created_at desc, d.about is null limit 1) as status,
       (select count(*) from activity_objective a where a.tenant_id = lo.tenant_id and a.lo_code = lo.code) as activities,
       (select count(*) from skill q where q.tenant_id = lo.tenant_id and q.lo_code = lo.code) as question_sets,
       -- a mark reaches its objective through its question: answer, question, question set (ADR 0128)
       (select count(*) from evidence_event e join item_result ir on ir.id = e.item_result_id join item i on i.id = ir.item_id
          join skill q on q.tenant_id = i.tenant_id and q.rung_code = i.rung_code
         where e.tenant_id = lo.tenant_id and q.lo_code = lo.code) as marks
from learning_objective lo
cross join lateral internal.objective_lines(lo.tenant_id, lo.code) l
left join curriculum_proposal p on p.id = lo.proposal_id
where lo.kind = 'academic' and not lo.retired
  and exists (select 1 from config b where b.tenant_id = lo.tenant_id and b.key = 'rebuild.bands'
               and b.value ?| (lo.band || lo.also_bands));
comment on view one_table is 'ADR 0125, 0128: one row per live academic objective taught in a band of rebuild.bands, its single values as columns (the sheet''s row) and counts of its activities, question sets and marks; every fact is read from the table that owns it, nothing is copied.';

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
