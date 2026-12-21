-- The 1:1 log (ADR 0275; Nimish, 21 Dec 2026: "There needs to be a mechanism where we are able to log 1v1s in the system, either
-- through a transcript or through a voice note or as a recording, and the system is able to generate like the action items ... So even
-- like this system itself becomes a complete repository of all 1v1 conversation ... what feedbacks we have given, what has been acted on").
--
-- * `pii.one_to_one`: one talk between a coordinator (or head, founder, owner) and a member of staff: who, who held it, the day, the words
--   of the talk (typed, pasted, or spoken and turned into words in the browser; no recording is kept anywhere), and the summary the holder
--   checked and signed. It is written once, when signed, and never changed: a correction is said at the next 1:1.
-- * Its actions are ordinary tasks (ADR 0260) with source '1:1' and `task.one_to_one_id`: each lands on its owner's My jobs, and the next
--   1:1 with the same person opens with the ones still open.
--
-- Who sees a 1:1 and its actions: the person it is about, who held it, and the school's coordinators, deputy coordinators, heads,
-- founders and owners (a coordinator's scope is the campus: the school has no line of who reports to whom). Nobody else: the
-- table is in `pii` (the words name people), which neither service reads but through the doors below. Who holds one: a coordinator, deputy coordinator, head, founder or owner.
--
-- ADDITIVE ONLY. Written to run twice.

create table if not exists pii.one_to_one (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  with_staff  uuid not null references staff(id),
  held_by     uuid not null references staff(id),
  held_on     date not null,
  words       text check (words is null or length(words) <= 100000),
  summary     text not null check (btrim(summary) <> '' and length(summary) <= 3000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (with_staff <> held_by)
);
create index if not exists one_to_one_with on pii.one_to_one (tenant_id, with_staff, held_on desc);

alter table task add column if not exists one_to_one_id uuid references pii.one_to_one(id);
create index if not exists task_one_to_one on task (one_to_one_id) where one_to_one_id is not null;
alter table task drop constraint if exists task_source_check;
alter table task add constraint task_source_check check (source in ('person', 'event', 'chat', 'ticket', '1:1'));

-- A 1:1 is never changed or taken away.
create or replace function internal.one_to_one_kept() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'a 1:1 is kept as it was signed: say a correction at the next one';
end $$;
drop trigger if exists one_to_one_kept on pii.one_to_one;
create trigger one_to_one_kept before update or delete on pii.one_to_one
  for each row execute function internal.one_to_one_kept();

-- ------------------------------------------------------------------ who may

-- Whether the signed-in person holds 1:1s (and sees every one).
create or replace function public.one_to_one_may_hold() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.my_roles() && array['coordinator', 'deputy_coordinator', 'head', 'founder', 'owner']
$$;

-- Whether the signed-in person sees this 1:1: who it is about, who held it, or who holds 1:1s.
create or replace function internal.one_to_one_sees(p_with uuid, p_held_by uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select from internal.resolve_staff() me where me.staff_id in (p_with, p_held_by)) or public.one_to_one_may_hold()
$$;

-- ------------------------------------------------------------------ reads

-- The people a holder talks with: every active member of staff but oneself, with their last 1:1 and their open and late 1:1 actions.
-- Someone who holds none sees only their own line (if they have had a 1:1).
create or replace function public.one_to_one_people()
returns table (staff_id uuid, name text, role_code text, last_on date, talks integer, open integer, late integer)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select r.staff_id, r.tenant_id, internal.school_day(r.tenant_id, now()) as today from internal.resolve_staff() r)
  select s.id, p.name, s.role_code,
         (select max(o.held_on) from pii.one_to_one o where o.with_staff = s.id),
         (select count(*)::integer from pii.one_to_one o where o.with_staff = s.id),
         (select count(*)::integer from task t join pii.one_to_one o on o.id = t.one_to_one_id where o.with_staff = s.id and t.state <> 'done'),
         (select count(*)::integer from task t join pii.one_to_one o on o.id = t.one_to_one_id
           where o.with_staff = s.id and t.state <> 'done' and t.due_on < me.today)
  from staff s join me on s.tenant_id = me.tenant_id
  left join pii.staff p on p.staff_id = s.id
  where s.active and (case when public.one_to_one_may_hold() then s.id <> me.staff_id
                           else s.id = me.staff_id and exists (select from pii.one_to_one o where o.with_staff = s.id) end)
  order by p.name nulls last
$$;

-- The 1:1s the signed-in person sees, newest first; with p_with, only those with that person.
create or replace function public.one_to_one_list(p_with uuid)
returns table (id uuid, with_staff uuid, with_name text, held_by uuid, held_name text, held_on date, summary text,
               actions integer, open integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select o.id, o.with_staff, pw.name, o.held_by, ph.name, o.held_on, o.summary,
         (select count(*)::integer from task t where t.one_to_one_id = o.id),
         (select count(*)::integer from task t where t.one_to_one_id = o.id and t.state <> 'done')
  from pii.one_to_one o
  left join pii.staff pw on pw.staff_id = o.with_staff
  left join pii.staff ph on ph.staff_id = o.held_by
  where o.tenant_id = public.my_tenant() and (p_with is null or o.with_staff = p_with)
    and internal.one_to_one_sees(o.with_staff, o.held_by)
  order by o.held_on desc, o.created_at desc
  limit 200
$$;

-- One 1:1 in full: the words, the summary and its actions as they stand now.
create or replace function public.one_to_one_get(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', o.id, 'with_staff', o.with_staff, 'with_name', pw.name, 'held_by', o.held_by, 'held_name', ph.name,
    'held_on', o.held_on, 'words', o.words, 'summary', o.summary, 'signed_at', o.created_at,
    'actions', coalesce((select jsonb_agg(jsonb_build_object('task_id', t.id, 'title', t.title, 'owner_id', t.owner_id, 'owner', po.name,
                                                             'due_on', t.due_on, 'state', t.state, 'done_at', t.done_at)
                                          order by t.due_on nulls last, t.title)
                         from task t left join pii.staff po on po.staff_id = t.owner_id where t.one_to_one_id = o.id), '[]'))
  from pii.one_to_one o
  left join pii.staff pw on pw.staff_id = o.with_staff
  left join pii.staff ph on ph.staff_id = o.held_by
  where o.id = p_id and o.tenant_id = public.my_tenant() and internal.one_to_one_sees(o.with_staff, o.held_by)
$$;

-- The actions still open from earlier 1:1s with this person (what the next 1:1 opens with), oldest due first.
create or replace function public.one_to_one_open_actions(p_with uuid)
returns table (task_id uuid, title text, owner_id uuid, owner text, due_on date, held_on date, one_to_one_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.title, t.owner_id, po.name, t.due_on, o.held_on, o.id
  from task t join pii.one_to_one o on o.id = t.one_to_one_id
  left join pii.staff po on po.staff_id = t.owner_id
  where o.tenant_id = public.my_tenant() and o.with_staff = p_with and t.state <> 'done'
    and internal.one_to_one_sees(o.with_staff, o.held_by)
  order by t.due_on nulls last, t.title
$$;

-- ------------------------------------------------------------------ writes

-- Sign a 1:1: it is kept, and each action becomes a task on its owner (source '1:1'). p_actions: [{"title", "who": "them" | "me",
-- "due_on": "YYYY-MM-DD" or null}], at most 20. Returns the 1:1's id.
create or replace function public.one_to_one_sign(p_with uuid, p_words text, p_summary text, p_actions jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid; v_tenant uuid; v_today date; v uuid; a jsonb;
  v_summary text := btrim(coalesce(p_summary, ''));
  v_words text := nullif(btrim(coalesce(p_words, '')), '');
  v_title text; v_due date;
begin
  select r.staff_id, r.tenant_id into v_me, v_tenant from internal.resolve_staff() r;
  if v_me is null or not public.one_to_one_may_hold() then raise exception 'only a coordinator, head or founder holds a 1:1'; end if;
  if p_with is null or p_with = v_me or not exists (select from staff where id = p_with and tenant_id = v_tenant and active) then
    raise exception 'choose who the 1:1 was with';
  end if;
  if v_summary = '' then raise exception 'write the summary first'; end if;
  if length(v_summary) > 3000 then raise exception 'keep the summary under 3,000 letters'; end if;
  if v_words is not null and length(v_words) > 100000 then raise exception 'the words are too long to keep'; end if;
  p_actions := coalesce(p_actions, '[]');
  if jsonb_typeof(p_actions) <> 'array' then raise exception 'the actions are not a list'; end if;
  if jsonb_array_length(p_actions) > 20 then raise exception 'keep it to 20 actions'; end if;
  v_today := internal.school_day(v_tenant, now());
  insert into pii.one_to_one (tenant_id, with_staff, held_by, held_on, words, summary)
  values (v_tenant, p_with, v_me, v_today, v_words, v_summary) returning id into v;
  for a in select * from jsonb_array_elements(p_actions) loop
    v_title := btrim(coalesce(a ->> 'title', ''));
    if v_title = '' then continue; end if;
    if length(v_title) > 200 then raise exception 'keep each action under 200 letters'; end if;
    if coalesce(a ->> 'who', '') not in ('them', 'me') then raise exception 'say who does each action'; end if;
    v_due := nullif(a ->> 'due_on', '')::date;
    if v_due is not null and v_due < v_today then raise exception 'an action is due today or later'; end if;
    insert into task (tenant_id, title, owner_id, asked_by, due_on, source, one_to_one_id)
    values (v_tenant, v_title, case when a ->> 'who' = 'them' then p_with else v_me end, v_me, v_due, '1:1', v);
  end loop;
  return v;
end $$;

-- Tick a 1:1 action done (or open again): its owner, who held the 1:1, or who holds 1:1s. Not gated by Work's pilot, so an educator
-- ticks their own from their 1:1 page.
create or replace function public.one_to_one_action_done(p_task uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid; t record;
begin
  select r.staff_id into v_me from internal.resolve_staff() r;
  select x.*, o.with_staff, o.held_by into t from task x join pii.one_to_one o on o.id = x.one_to_one_id
  where x.id = p_task and x.tenant_id = public.my_tenant();
  if not found or v_me is null or not internal.one_to_one_sees(t.with_staff, t.held_by) then raise exception 'that action was not found'; end if;
  if not (t.owner_id = v_me or t.held_by = v_me or public.one_to_one_may_hold()) then
    raise exception 'only who does it, or who held the 1:1, can tick it';
  end if;
  if coalesce(p_done, true) then
    update task set state = 'done', done_at = now(), done_by = v_me, updated_at = now() where id = p_task and state <> 'done';
  else
    update task set state = 'todo', done_at = null, done_by = null, updated_at = now() where id = p_task and state = 'done';
  end if;
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function public.one_to_one_may_hold(), internal.one_to_one_sees(uuid, uuid), public.one_to_one_people(),
  public.one_to_one_list(uuid), public.one_to_one_get(uuid), public.one_to_one_open_actions(uuid),
  public.one_to_one_sign(uuid, text, text, jsonb), public.one_to_one_action_done(uuid, boolean) from public;
revoke all on pii.one_to_one from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- what was said in a 1:1 is read only through the doors, which check who may
    revoke all on pii.one_to_one from app_web;
    grant execute on function public.one_to_one_may_hold(), public.one_to_one_people(), public.one_to_one_list(uuid),
      public.one_to_one_get(uuid), public.one_to_one_open_actions(uuid), public.one_to_one_sign(uuid, text, text, jsonb),
      public.one_to_one_action_done(uuid, boolean) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    revoke all on pii.one_to_one from app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on pii.one_to_one from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on pii.one_to_one from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'one_to_one', null, null, null, 'school_wide', 'a 1:1 talk with a member of staff: its words (which may name people) and signed summary; staff by id; read by the site only through the one_to_one doors (the person, who held it, coordinators, heads, founders), never directly')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
