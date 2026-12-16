-- What adults see a child do, beyond papers (ADR 0240; Nimish, 16 Dec 2026: "observations being logged from parents in terms of
-- tickets ... from teachers if the child is showing some behavior ... PT, arts and skills teachers ... the system needs to
-- transcribe, have some red, amber, green notations, some kind of attribute around, tagging it ... if the child is repeating a
-- certain behavior or if we are seeing some trend, the system is able to recognize that").
--
-- * `pii.observation`: one row a thing an adult saw one child do, confirmed by the person who saw it: the day, the area (one of
--   the school's pillars, `config observation.areas`), a theme inside it, a colour and the words. The colour is on the NOTE,
--   never on the child: green a strength seen, amber something to watch, red "an adult needs to act today" (safety, distress),
--   which opens a follow-up until someone who may close it closes it. Red is never a trait and never reaches a parent.
--   Words about a child sit in pii. A note is never changed: a correction or a withdrawal is a new row that replaces it
--   (`supersedes`), as evidence is; only the follow-up columns are filled in later, once.
-- * A pattern is counted, never stored: `config observation.pattern` (3 notes, same theme and colour, on 2 or more days, within
--   6 weeks). One note is never a label.
-- * The website writes only through the doors below and reads through `observations_of`, which keeps red notes' words to the
--   person who wrote them, the child's class educators and the coordinator, head, founders and owner.
--
-- ADDITIVE ONLY: one table, eight functions, two config rows. Written to run twice.

create table if not exists pii.observation (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenant(id) on delete cascade,
  child_id         uuid not null references child(id) on delete cascade,
  class_id         uuid references school_class(id),
  observed_on      date not null,
  area             text not null check (btrim(area) <> ''),
  theme            text check (theme is null or btrim(theme) <> ''),
  signal           text not null check (signal in ('green', 'amber', 'red')),
  words            text not null check (length(btrim(words)) between 3 and 600),
  source           text not null check (source in ('typed', 'voice', 'lesson', 'ticket')),
  source_ref       uuid,
  observed_by      uuid not null references staff(id),
  supersedes       uuid references pii.observation(id),
  withdrawn        boolean not null default false,
  reason           text check (reason is null or btrim(reason) <> ''),
  follow_up_closed_at timestamptz,
  follow_up_closed_by uuid references staff(id),
  follow_up_note   text check (follow_up_note is null or length(follow_up_note) <= 600),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((supersedes is null) = (reason is null)),
  check (not withdrawn or supersedes is not null),
  check ((follow_up_closed_at is null) = (follow_up_closed_by is null)),
  check (follow_up_closed_at is null or signal = 'red')
);
create index if not exists observation_child_idx on pii.observation (tenant_id, child_id, observed_on desc);
create unique index if not exists observation_replaced_once on pii.observation (supersedes) where supersedes is not null;

-- A note is never changed; only a red note's follow-up is closed, once.
create or replace function internal.observation_kept() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    -- a child's record is removed on a parent's request (PRIVACY): only then may its notes go
    if exists (select from child c where c.id = old.child_id) then
      raise exception 'an observation is never deleted: withdraw it, which keeps why';
    end if;
    return old;
  end if;
  if (new.tenant_id, new.child_id, new.class_id, new.observed_on, new.area, new.theme, new.signal, new.words, new.source,
      new.source_ref, new.observed_by, new.supersedes, new.withdrawn, new.reason, new.created_at)
     is distinct from
     (old.tenant_id, old.child_id, old.class_id, old.observed_on, old.area, old.theme, old.signal, old.words, old.source,
      old.source_ref, old.observed_by, old.supersedes, old.withdrawn, old.reason, old.created_at)
     or old.follow_up_closed_at is not null then
    raise exception 'an observation is never changed: correct it, which adds a new note in its place';
  end if;
  return new;
end $$;
drop trigger if exists observation_kept on pii.observation;
create trigger observation_kept before update or delete on pii.observation
  for each row execute function internal.observation_kept();

-- The signed-in person's staff id and school, when they may see this child's learning; refused otherwise.
create or replace function internal.observation_reader(p_child uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select staff_id into v from internal.resolve_staff();
  if v is null then raise exception 'sign in first'; end if;
  if not (public.my_reach('learning') = 'all'
          or (public.my_reach('learning') = 'own' and p_child = any (public.my_ids('learning', 'child')))) then
    raise exception 'this child is not in a class you teach';
  end if;
  if not exists (select from child c where c.id = p_child and c.tenant_id = public.my_tenant()) then
    raise exception 'that child was not found';
  end if;
  return v;
end $$;

-- Whether the signed-in person may read a red note's words and close its follow-up: the coordinator, head, founders and owner,
-- and the class educators of the class the note was written in. (Whoever wrote a note may always read it.)
create or replace function internal.observation_minder(p_class uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.my_roles() && array['owner', 'founder', 'coordinator', 'head']
      or exists (select from internal.resolve_staff() me
                 cross join lateral (select internal.school_day(me.tenant_id, now()) as d) today
                 join staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
                   and g.role_code = 'class_teacher' and g.school_class_id = p_class
                   and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d))
$$;

-- The area and theme are the school's (config observation.areas); the words are kept short; the day is no later than today
-- and no older than a month.
create or replace function internal.observation_check(p_tenant uuid, p_area text, p_theme text, p_signal text, p_words text,
                                                      p_on date) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_area jsonb;
begin
  select a into v_area from config c, jsonb_array_elements(c.value) a
  where c.tenant_id = p_tenant and c.key = 'observation.areas' and a ->> 'code' = p_area;
  if v_area is null then raise exception 'choose one of the school''s areas'; end if;
  if p_theme is not null and not exists (select from jsonb_array_elements(coalesce(v_area -> 'themes', '[]')) t
                                         where t ->> 'code' = p_theme) then
    raise exception 'that theme is not in this area';
  end if;
  if p_signal is null or p_signal not in ('green', 'amber', 'red') then raise exception 'choose green, amber or red'; end if;
  if length(btrim(coalesce(p_words, ''))) < 3 then raise exception 'say in a few words what you saw'; end if;
  if length(p_words) > 600 then raise exception 'keep it under 600 characters'; end if;
  if p_on is null or p_on > internal.school_day(p_tenant, now()) then raise exception 'the day cannot be after today'; end if;
  if p_on < internal.school_day(p_tenant, now()) - 31 then raise exception 'write it within a month of seeing it'; end if;
end $$;

-- A new note about one child, in the signed-in person's name.
create or replace function public.observation_add(p_child uuid, p_area text, p_theme text, p_signal text, p_words text,
                                                   p_on date, p_source text default 'typed', p_source_ref uuid default null)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.observation_reader(p_child); v_tenant uuid := public.my_tenant(); v_class uuid; v_id uuid;
begin
  perform internal.observation_check(v_tenant, p_area, nullif(btrim(coalesce(p_theme, '')), ''), p_signal, p_words, p_on);
  if coalesce(p_source, '') not in ('typed', 'voice', 'lesson', 'ticket') then raise exception 'unknown source'; end if;
  select e.class_id into v_class from enrolment e
  where e.tenant_id = v_tenant and e.child_id = p_child and e.from_date <= p_on and (e.to_date is null or e.to_date > p_on)
  order by e.from_date desc limit 1;
  insert into pii.observation (tenant_id, child_id, class_id, observed_on, area, theme, signal, words, source, source_ref, observed_by)
  values (v_tenant, p_child, v_class, p_on, p_area, nullif(btrim(coalesce(p_theme, '')), ''), p_signal, btrim(p_words),
          p_source, p_source_ref, v_me)
  returning id into v_id;
  return v_id;
end $$;

-- A note put right: a new note in its place, saying why. Its writer, or someone who minds the class.
create or replace function public.observation_correct(p_id uuid, p_area text, p_theme text, p_signal text, p_words text,
                                                       p_reason text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare o pii.observation; v_me uuid; v_id uuid;
begin
  select * into o from pii.observation where id = p_id and tenant_id = public.my_tenant()
    and not exists (select from pii.observation x where x.supersedes = p_id) for update;
  if o.id is null then raise exception 'that note was not found, or was already replaced'; end if;
  if o.withdrawn then raise exception 'a withdrawn note cannot be corrected'; end if;
  v_me := internal.observation_reader(o.child_id);
  if o.observed_by <> v_me and not internal.observation_minder(o.class_id) then
    raise exception 'only the person who wrote it, or a class educator or coordinator, can correct it';
  end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'say why it is corrected'; end if;
  perform internal.observation_check(o.tenant_id, p_area, nullif(btrim(coalesce(p_theme, '')), ''), p_signal, p_words, o.observed_on);
  insert into pii.observation (tenant_id, child_id, class_id, observed_on, area, theme, signal, words, source, source_ref,
                               observed_by, supersedes, reason)
  values (o.tenant_id, o.child_id, o.class_id, o.observed_on, p_area, nullif(btrim(coalesce(p_theme, '')), ''), p_signal,
          btrim(p_words), o.source, o.source_ref, v_me, o.id, btrim(p_reason))
  returning id into v_id;
  return v_id;
end $$;

-- A note taken back: a withdrawal in its place, saying why; the note no longer counts or shows.
create or replace function public.observation_withdraw(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o pii.observation; v_me uuid;
begin
  select * into o from pii.observation where id = p_id and tenant_id = public.my_tenant() and not withdrawn
    and not exists (select from pii.observation x where x.supersedes = p_id) for update;
  if o.id is null then raise exception 'that note was not found, or was already replaced'; end if;
  v_me := internal.observation_reader(o.child_id);
  if o.observed_by <> v_me and not internal.observation_minder(o.class_id) then
    raise exception 'only the person who wrote it, or a class educator or coordinator, can withdraw it';
  end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'say why it is withdrawn'; end if;
  insert into pii.observation (tenant_id, child_id, class_id, observed_on, area, theme, signal, words, source, source_ref,
                               observed_by, supersedes, withdrawn, reason)
  values (o.tenant_id, o.child_id, o.class_id, o.observed_on, o.area, o.theme, o.signal, o.words, o.source, o.source_ref,
          v_me, o.id, true, btrim(p_reason));
end $$;

-- A red note's follow-up closed, once, with what was done.
create or replace function public.observation_close(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o pii.observation; v_me uuid;
begin
  select * into o from pii.observation where id = p_id and tenant_id = public.my_tenant() for update;
  if o.id is null or o.signal <> 'red' or o.withdrawn then raise exception 'that follow-up was not found'; end if;
  if o.follow_up_closed_at is not null then raise exception 'that follow-up is already closed'; end if;
  v_me := internal.observation_reader(o.child_id);
  if not internal.observation_minder(o.class_id) then
    raise exception 'only a class educator, the coordinator or the head closes a follow-up';
  end if;
  if btrim(coalesce(p_note, '')) = '' then raise exception 'say what was done'; end if;
  update pii.observation set follow_up_closed_at = now(), follow_up_closed_by = v_me, follow_up_note = btrim(p_note)
  where id = p_id;
end $$;

-- A child's notes that stand (not replaced, not withdrawn), newest first, each with how many notes of its theme and colour
-- stand within the pattern window and whether they make a pattern. A red note's words show only to its writer and to those
-- who mind the class; to others it reads "Needs an adult: seen by the coordinator" with no words.
create or replace function public.observations_of(p_child uuid)
returns table (id uuid, observed_on date, area text, theme text, signal text, words text, by_name text, by_me boolean,
               source text, follow_up text, follow_up_note text, closed_by text, may_change boolean, may_close boolean,
               same_n integer, same_days integer, pattern boolean, corrected boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.observation_reader(p_child); v_tenant uuid := public.my_tenant(); v_rule jsonb;
begin
  select c.value into v_rule from config c where c.tenant_id = v_tenant and c.key = 'observation.pattern';
  return query
  with live as (
    select o.* from pii.observation o
    where o.tenant_id = v_tenant and o.child_id = p_child and not o.withdrawn
      and not exists (select from pii.observation x where x.supersedes = o.id)
  )
  select o.id, o.observed_on, o.area, o.theme, o.signal,
         case when o.signal <> 'red' or o.observed_by = v_me or internal.observation_minder(o.class_id) then o.words end,
         ps.name, o.observed_by = v_me, o.source,
         case when o.signal = 'red' then case when o.follow_up_closed_at is null then 'open' else 'closed' end end,
         case when o.signal <> 'red' or internal.observation_minder(o.class_id) then o.follow_up_note end,
         pc.name,
         o.observed_by = v_me or internal.observation_minder(o.class_id),
         o.signal = 'red' and o.follow_up_closed_at is null and internal.observation_minder(o.class_id),
         s.n, s.days,
         o.signal <> 'red' and s.n >= coalesce((v_rule ->> 'notes')::int, 3) and s.days >= coalesce((v_rule ->> 'days')::int, 2),
         o.supersedes is not null
  from live o
  left join pii.staff ps on ps.staff_id = o.observed_by
  left join pii.staff pc on pc.staff_id = o.follow_up_closed_by
  cross join lateral (
    select count(*)::int as n, count(distinct l.observed_on)::int as days from live l
    where l.area = o.area and l.theme is not distinct from o.theme and l.signal = o.signal
      and l.observed_on between o.observed_on - 7 * coalesce((v_rule ->> 'weeks')::int, 6) and o.observed_on
  ) s
  order by o.observed_on desc, o.created_at desc;
end $$;

-- ------------------------------------------------------------------ the school's areas and the pattern rule

insert into public.config (tenant_id, key, value, description)
select t.id, 'observation.areas', '[
  {"code": "independence", "words": "Independence", "pillar": "IND", "themes": [
    {"code": "manages_own_things", "words": "Manages own things"}, {"code": "solves_own_problems", "words": "Solves own problems"},
    {"code": "asks_for_help_well", "words": "Asks for help at the right time"}, {"code": "waits_for_adult", "words": "Waits for an adult to sort it"}]},
  {"code": "expression", "words": "Expression", "pillar": "EXP", "themes": [
    {"code": "speaks_up", "words": "Speaks up in a group"}, {"code": "explains_thinking", "words": "Explains own thinking"},
    {"code": "quiet_in_group", "words": "Quiet in a group"}]},
  {"code": "critical_thinking", "words": "Critical thinking", "pillar": "CRT", "themes": [
    {"code": "spots_patterns", "words": "Spots patterns and reasons"}, {"code": "tries_another_way", "words": "Tries another way when stuck"},
    {"code": "gives_up_quickly", "words": "Gives up quickly when stuck"}]},
  {"code": "creativity", "words": "Creativity", "pillar": "CRE", "themes": [
    {"code": "own_ideas", "words": "Brings own ideas"}, {"code": "makes_and_builds", "words": "Makes and builds"}]},
  {"code": "curiosity", "words": "Curiosity", "pillar": "CUR", "themes": [
    {"code": "asks_why", "words": "Asks questions beyond the lesson"}, {"code": "brings_from_home", "words": "Brings things to find out about"},
    {"code": "loses_interest", "words": "Loses interest quickly"}]},
  {"code": "empathy", "words": "Empathy and happiness", "pillar": "EMP", "themes": [
    {"code": "includes_others", "words": "Includes others"}, {"code": "helps_others", "words": "Helps without being asked"},
    {"code": "upset_easily", "words": "Upset easily"}, {"code": "unkind_words", "words": "Unkind words to others"}]},
  {"code": "courage", "words": "Courage", "pillar": "COU", "themes": [
    {"code": "tries_new_things", "words": "Tries new things"}, {"code": "speaks_first", "words": "Goes first when others hold back"},
    {"code": "avoids_new_things", "words": "Holds back from new things"}]},
  {"code": "self_control", "words": "Self-control", "themes": [
    {"code": "waits_turn", "words": "Waits for a turn"}, {"code": "pushes_in", "words": "Pushes in or grabs"},
    {"code": "calms_down", "words": "Calms down after upset"}, {"code": "hurts_others", "words": "Hurts others when upset"}]},
  {"code": "body", "words": "Body and movement", "themes": [
    {"code": "strong_mover", "words": "Strong, sure mover"}, {"code": "team_play", "words": "Plays well in a team"},
    {"code": "tires_quickly", "words": "Tires quickly"}]},
  {"code": "arts", "words": "Arts and music", "themes": [
    {"code": "rhythm_and_voice", "words": "Rhythm and voice"}, {"code": "drawing_and_making", "words": "Drawing and making"},
    {"code": "performs", "words": "Performs for others"}]}
]'::jsonb,
  'The areas an observation is tagged to (ADR 0240): the school''s seven pillars (the skill registry''s IND, EXP, CRT, CRE, CUR, EMP, COU) and Self-control, Body and movement, Arts and music, each with its themes. A theme''s code is kept with its notes: never rename one that has notes; add a new one. DRAFT: the themes are a first list to be rewritten with Akanksha.'
from public.tenant t
on conflict (tenant_id, key) do nothing;

insert into public.config (tenant_id, key, value, description)
select t.id, 'observation.pattern', '{"notes": 3, "days": 2, "weeks": 6}'::jsonb,
  'When notes make a pattern (ADR 0240): at least `notes` notes standing, of the same area, theme and colour, on at least `days` different days, within `weeks` weeks. One note is never a label; red notes are never a pattern (each is a follow-up).'
from public.tenant t
on conflict (tenant_id, key) do nothing;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.observation_kept(), internal.observation_reader(uuid), internal.observation_minder(uuid),
  internal.observation_check(uuid, text, text, text, text, date),
  public.observation_add(uuid, text, text, text, text, date, text, uuid),
  public.observation_correct(uuid, text, text, text, text, text), public.observation_withdraw(uuid, text),
  public.observation_close(uuid, text), public.observations_of(uuid) from public;
revoke all on pii.observation from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site reads and writes notes only through these doors
    revoke all on pii.observation from app_web;
    grant execute on function public.observation_add(uuid, text, text, text, text, date, text, uuid),
      public.observation_correct(uuid, text, text, text, text, text), public.observation_withdraw(uuid, text),
      public.observation_close(uuid, text), public.observations_of(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then revoke all on pii.observation from anon; end if;
  if exists (select from pg_roles where rolname = 'authenticated') then revoke all on pii.observation from authenticated; end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'observation', 'learning', 'child_id', 'child', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
