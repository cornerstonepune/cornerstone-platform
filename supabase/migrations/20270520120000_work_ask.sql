-- Work: a small assistant each member of staff can ask (ADR 0264). A question, typed or spoken, is answered by the engine from the
-- school's own records and only what that person may see (`POST /work/ask`); this migration holds what the website needs:
--
-- * `ask_log`: every question and answer, kept with the intent, the sources shown, the model and its cost, and the person's thumbs.
--   Names live only in `pii`: the question and answer are kept as the model saw them, with a child as "Child A", and `people`
--   says which child each stand-in was, so the website puts the name back only for the person who asked.
-- * `internal.ask_me()` / `public.ask_open()`: the pilot switch `work.ask` (roles, or "all"), on top of Work being open to the person.
-- * Doors the website uses: `ask_history` (one's own questions), `ask_log_list` (leaders, right `events`) and `ask_feedback` (one's own
--   thumbs). The engine writes the log; the website never writes the table directly.
--
-- A missing `work.ask` row means nobody (the seed carries the row for a new school).
-- ADDITIVE ONLY: one table, two config rows, six functions. Written to run twice.

create table if not exists ask_log (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  staff_id    uuid not null references staff(id),
  question    text not null check (length(question) <= 1000),
  via         text not null default 'text' check (via in ('text', 'voice')),
  intent      text not null check (intent in ('plan', 'howto', 'child', 'pending', 'instruction', 'unknown')),
  sources     jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  people      jsonb not null default '{}'::jsonb check (jsonb_typeof(people) = 'object'),
  answer      text not null check (length(answer) <= 4000),
  model       text,
  cost_inr    numeric(10, 4),
  flow_run_id uuid,
  helpful     boolean,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ask_log_person on ask_log (tenant_id, staff_id, created_at desc);
create index if not exists ask_log_school on ask_log (tenant_id, created_at desc);

-- The pilot switch (ADR 0264): who may ask while the assistant is piloted. Starts with the roles that see Work.
insert into config (tenant_id, key, value, description)
select t.id, 'work.ask', '{"roles": ["owner", "founder", "coordinator", "head"]}'::jsonb,
       'Who may ask the assistant (ADR 0264) while it is piloted: "roles" lists role codes, or the value is "all" for every member of staff Work is open to. Work itself must be open to them (work.on).'
from tenant t
on conflict (tenant_id, key) do nothing;

insert into config (tenant_id, key, value, description)
select t.id, 'work.ask_daily_max', '60'::jsonb,
       'The most questions one member of staff may ask the assistant in a school day (ADR 0264): the cost stays small while it is piloted.'
from tenant t
on conflict (tenant_id, key) do nothing;

-- The signed-in person's staff id when the assistant is open to them: Work is open to them and `work.ask` names one of their roles.
create or replace function internal.ask_me() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select me.staff_id from internal.resolve_staff() me
  where internal.work_me() is not null
    and (
      (select c.value from config c where c.tenant_id = me.tenant_id and c.key = 'work.ask') = '"all"'::jsonb
      or (select c.value -> 'roles' from config c where c.tenant_id = me.tenant_id and c.key = 'work.ask') = '"all"'::jsonb
      or ((select c.value -> 'roles' from config c where c.tenant_id = me.tenant_id and c.key = 'work.ask') ?| internal.my_roles())
    )
$$;

create or replace function public.ask_open() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.ask_me() is not null
$$;

-- One's own questions, newest first.
create or replace function public.ask_history(p_limit integer default 30)
returns table (id uuid, question text, via text, intent text, sources jsonb, people jsonb, answer text, helpful boolean, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.id, l.question, l.via, l.intent, l.sources, l.people, l.answer, l.helpful, l.created_at
  from ask_log l
  where internal.ask_me() is not null and l.staff_id = internal.ask_me() and l.tenant_id = public.my_tenant()
  order by l.created_at desc, l.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;

-- Everyone's questions, for leaders (right `events`) to fine-tune the assistant: stand-ins, never names; the role, never the person.
create or replace function public.ask_log_list(p_limit integer default 50, p_before timestamptz default null)
returns table (id uuid, role_code text, question text, via text, intent text, sources jsonb, answer text, model text, cost_inr numeric,
               helpful boolean, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.id, s.role_code, l.question, l.via, l.intent, l.sources, l.answer, l.model, l.cost_inr, l.helpful, l.created_at
  from ask_log l join staff s on s.id = l.staff_id
  where internal.ask_me() is not null and 'events' = any (public.my_rights()) and l.tenant_id = public.my_tenant()
    and (p_before is null or l.created_at < p_before)
  order by l.created_at desc, l.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

-- The thumbs on one's own answer: up (true), down (false), or taken back (null).
create or replace function public.ask_feedback(p_id uuid, p_helpful boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.ask_me();
begin
  if v_me is null then raise exception 'The assistant is not open to you'; end if;
  update ask_log set helpful = p_helpful where id = p_id and staff_id = v_me and tenant_id = public.my_tenant();
  if not found then raise exception 'that answer was not found'; end if;
end $$;

-- The children (among `p_allowed`, the ones the person may be told about) that a name word names, whole word, first or last name. The
-- engine passes the allowed ids and never learns of any other child; each child found is logged as a read (`find_child`).
create or replace function pii.ask_find_children(p_tenant uuid, p_word text, p_allowed uuid[], p_actor text) returns setof uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with found as (
    select c.child_id as id from pii.child c
    where c.tenant_id = p_tenant and c.child_id = any (p_allowed) and btrim(coalesce(p_word, '')) <> ''
      and (lower(c.first_name) = lower(btrim(p_word)) or lower(c.last_name) = lower(btrim(p_word)))
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select p_tenant, p_actor, f.id, 'find_child' from found f
  )
  select f.id from found f order by f.id;
end $$;

revoke all on function pii.ask_find_children(uuid, text, uuid[], text) from public;

revoke all on function internal.ask_me(), public.ask_open(), public.ask_history(integer),
  public.ask_log_list(integer, timestamptz), public.ask_feedback(uuid, boolean) from public;
revoke all on ask_log from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site reads every public table (CP-27) but reads this one only through the doors and never writes it
    revoke insert, update, delete, truncate on ask_log from app_web;
    grant execute on function public.ask_open(), public.ask_history(integer), public.ask_log_list(integer, timestamptz),
      public.ask_feedback(uuid, boolean) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    -- the engine writes a question and its answer and counts the day's questions; it never changes one
    grant select, insert on ask_log to app_engine;
    grant execute on function pii.ask_find_children(uuid, text, uuid[], text) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on ask_log from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on ask_log from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'ask_log', null, null, null, 'school_wide', 'what staff asked the assistant and what it answered, with a child as a stand-in ("Child A") and the child''s id only in `people`; read by the site only through ask_history (one''s own) and ask_log_list (leaders), never directly')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
