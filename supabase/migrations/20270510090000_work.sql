-- Work: events, tasks, playbooks and staff chat (ADR 0260; Nimish, 18 Dec 2026: "a proper system ... a project manager who
-- owns the project, a bunch of tasks ... conversations within the task, so things are on record ... tag something urgent
-- ... at <a founder>, we need to work on the Neev campus by next week, and that gets created as a task"; and on the
-- Learning Showcase: "there are pre-instructions ... do's and don'ts ... store these documents as templates").
--
-- * `playbook`: how the school does a recurring job ("Learning Showcase", "Send term reports"): a name, whether it makes an
--   event or a single job, what it is for, and who keeps it. Edited in place; the database's change_log keeps the history.
-- * `playbook_step`: one step of a playbook: what, which role does it, how many days before the event (0 = the day,
--   negative = after), the instructions, do's and don'ts, and the documents from the Documents library it uses, each
--   marked must_send, reference or fill_in.
-- * `school_event`: an event the school runs, as a project: name, date, owner, the playbook or earlier event it came from.
-- * `task`: one piece of work for one person (or nobody yet): what, who asked, when it is due, its state (todo, doing,
--   waiting, done), urgent or not, and the event it belongs to. A task made from a playbook keeps a copy of the step's
--   instructions and documents as they were that day (`how`, `docs`), so a later edit never rewrites what someone was told.
--   A must-send document must be ticked as sent (`sent_docs`) or a reason written before the task is done.
-- * `chat_thread`, `chat_member`, `chat_message`: staff talk (ported from Argus, ADRs 0125/0126/0156/0160 there). A thread
--   is a direct chat, a room an event-right holder made, the room of a class, of an event, of a task, or Staff notices.
--   Who may read a class, event, task or notices thread is worked out from the school's own records each time (the class's
--   grants, the event's tasks, the task's people), so nobody keeps member lists in step; `chat_member` keeps how far each
--   person has read, and the members of direct chats and rooms. Files are kept in storage, named in `chat_message.files`.
--
-- Rights: `work` (see and do one's own work: every staff role), `events` (make events, give work to anyone, mark urgent,
-- make rooms, post Staff notices) and `playbooks` (keep playbooks). The switch `work.on` names the roles that see Work while
-- it is piloted; everyone else's doors answer as if it did not exist.
--
-- ADDITIVE ONLY. Written to run twice.

-- ------------------------------------------------------------------ tables

create table if not exists playbook (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  name        text not null check (btrim(name) <> '' and length(name) <= 120),
  kind        text not null default 'event' check (kind in ('event', 'job')),
  purpose     text check (length(purpose) <= 1000),
  keeper_id   uuid references staff(id),
  removed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists playbook_name_key on playbook (tenant_id, lower(name)) where removed_at is null;

create table if not exists playbook_step (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenant(id) on delete cascade,
  playbook_id  uuid not null references playbook(id) on delete cascade,
  ord          integer not null check (ord >= 0),
  title        text not null check (btrim(title) <> '' and length(title) <= 200),
  role_code    text,
  days_before  integer not null default 0 check (days_before between -60 and 365),
  instructions text check (length(instructions) <= 2000),
  dos          text[] not null default '{}',
  donts        text[] not null default '{}',
  docs         jsonb not null default '[]' check (jsonb_typeof(docs) = 'array'),
  removed_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (tenant_id, role_code) references role (tenant_id, code)
);
create index if not exists playbook_step_playbook on playbook_step (playbook_id) where removed_at is null;

create table if not exists school_event (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenant(id) on delete cascade,
  name          text not null check (btrim(name) <> '' and length(name) <= 120),
  on_date       date not null,
  owner_id      uuid not null references staff(id),
  playbook_id   uuid references playbook(id),
  from_event_id uuid references school_event(id),
  state         text not null default 'planning' check (state in ('planning', 'done', 'cancelled')),
  made_by       uuid references staff(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists school_event_date on school_event (tenant_id, on_date);

create table if not exists task (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  title           text not null check (btrim(title) <> '' and length(title) <= 200),
  owner_id        uuid references staff(id),
  asked_by        uuid references staff(id),
  due_on          date,
  due_time        time,
  state           text not null default 'todo' check (state in ('todo', 'doing', 'waiting', 'done')),
  urgent          boolean not null default false,
  event_id        uuid references school_event(id),
  step_id         uuid references playbook_step(id),
  days_before     integer,
  how             jsonb check (how is null or jsonb_typeof(how) = 'object'),
  docs            jsonb not null default '[]' check (jsonb_typeof(docs) = 'array'),
  sent_docs       uuid[] not null default '{}',
  source          text not null default 'person' check (source in ('person', 'event', 'chat', 'ticket')),
  from_message_id uuid,
  done_at         timestamptz,
  done_by         uuid references staff(id),
  done_note       text check (length(done_note) <= 500),
  seen_at         timestamptz,
  alerted         jsonb not null default '{}' check (jsonb_typeof(alerted) = 'object'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((state = 'done') = (done_at is not null))
);
create index if not exists task_owner_open on task (tenant_id, owner_id, due_on) where state <> 'done';
create index if not exists task_asked_open on task (tenant_id, asked_by) where state <> 'done';
create index if not exists task_event on task (event_id);

create table if not exists chat_thread (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  kind            text not null check (kind in ('direct', 'room', 'class', 'event', 'task', 'notices')),
  title           text check (length(title) <= 120),
  school_class_id uuid references school_class(id),
  event_id        uuid references school_event(id),
  task_id         uuid references task(id),
  direct_key      text,
  made_by         uuid references staff(id),
  last_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((kind = 'class') = (school_class_id is not null)),
  check ((kind = 'event') = (event_id is not null)),
  check ((kind = 'task') = (task_id is not null)),
  check ((kind = 'direct') = (direct_key is not null)),
  check (kind not in ('room') or btrim(coalesce(title, '')) <> '')
);
create unique index if not exists chat_thread_class on chat_thread (school_class_id) where kind = 'class';
create unique index if not exists chat_thread_event on chat_thread (event_id) where kind = 'event';
create unique index if not exists chat_thread_task on chat_thread (task_id) where kind = 'task';
create unique index if not exists chat_thread_direct on chat_thread (tenant_id, direct_key) where kind = 'direct';
create unique index if not exists chat_thread_notices on chat_thread (tenant_id) where kind = 'notices';

create table if not exists chat_member (
  thread_id  uuid not null references chat_thread(id) on delete cascade,
  staff_id   uuid not null references staff(id),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  is_admin   boolean not null default false,
  joined_at  timestamptz not null default now(),
  left_at    timestamptz,
  read_upto  timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (thread_id, staff_id)
);
create index if not exists chat_member_staff on chat_member (staff_id);

create table if not exists chat_message (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  thread_id   uuid not null references chat_thread(id) on delete cascade,
  author_id   uuid references staff(id),
  kind        text not null default 'text' check (kind in ('text', 'system')),
  body        text not null check (length(body) <= 4000),
  files       jsonb not null default '[]' check (jsonb_typeof(files) = 'array'),
  mentions    uuid[] not null default '{}',
  task_id     uuid references task(id),
  client_key  text check (length(client_key) <= 80),
  withdrawn_at timestamptz,
  created_at  timestamptz not null default clock_timestamp(),
  updated_at  timestamptz not null default now(),
  check (kind = 'system' or author_id is not null),
  check (btrim(body) <> '' or jsonb_array_length(files) > 0)
);
create index if not exists chat_message_thread on chat_message (thread_id, created_at desc);
create unique index if not exists chat_message_client on chat_message (thread_id, client_key) where client_key is not null;
create index if not exists chat_message_since on chat_message (tenant_id, created_at);

-- ------------------------------------------------------------------ who may

-- The signed-in person's staff id when Work is open to them (right `work`, and a role named in `work.on` while it is
-- piloted); null otherwise.
create or replace function internal.work_me() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select me.staff_id from internal.resolve_staff() me
  where 'work' = any (public.my_rights())
    and (
      coalesce((select c.value -> 'roles' from config c where c.tenant_id = me.tenant_id and c.key = 'work.on'), '"all"'::jsonb) = '"all"'::jsonb
      or ((select c.value -> 'roles' from config c where c.tenant_id = me.tenant_id and c.key = 'work.on') ?| internal.my_roles())
    )
$$;

create or replace function internal.work_need() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid := internal.work_me();
begin
  if v is null then raise exception 'Work is not open to you'; end if;
  return v;
end $$;

-- Whether Work is open to the signed-in person (the menu line, the On me tab): the pilot switch and the right `work`.
create or replace function public.work_open() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.work_me() is not null
$$;

-- Whether the signed-in person may run this event: its owner, or someone with the right `events`.
create or replace function internal.work_runs(p_event uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select 'events' = any (public.my_rights())
      or exists (select from school_event e where e.id = p_event and e.owner_id = internal.work_me())
$$;

-- Every member of staff with Work sees every event (the school's events are not secret); only who runs one may change it.
create or replace function internal.event_open_to_me(p_event uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.work_me() is not null
     and exists (select from school_event e where e.id = p_event and e.tenant_id = public.my_tenant())
$$;

-- Whether the signed-in person may see a task: theirs, asked by them, in an event they can see, or they hold `events`.
create or replace function internal.task_open_to_me(p_task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select internal.work_me() is not null and exists (
    select from task t where t.id = p_task and t.tenant_id = public.my_tenant() and (
      t.owner_id = internal.work_me() or t.asked_by = internal.work_me() or 'events' = any (public.my_rights())
      or (t.event_id is not null and internal.event_open_to_me(t.event_id))
      or exists (select from chat_thread h join chat_member m on m.thread_id = h.id
                 where h.task_id = t.id and m.staff_id = internal.work_me() and m.left_at is null)))
$$;

-- Whether the signed-in person reads a chat thread.
create or replace function internal.chat_open_to_me(p_thread uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select from chat_thread h
    cross join lateral (select internal.work_me() as me, internal.school_day(h.tenant_id, now()) as d) w
    where h.id = p_thread and h.tenant_id = public.my_tenant() and w.me is not null and (
      (h.kind = 'notices')
      or (h.kind in ('direct', 'room') and exists (select from chat_member m where m.thread_id = h.id and m.staff_id = w.me
                                                    and m.left_at is null))
      or (h.kind = 'class' and ('events' = any (public.my_rights()) or exists (
            select from staff_role_grant g where g.staff_id = w.me and g.school_class_id = h.school_class_id
            and g.valid_from <= w.d and (g.valid_to is null or g.valid_to > w.d))))
      or (h.kind = 'event' and ('events' = any (public.my_rights()) or exists (
            select from school_event e where e.id = h.event_id and e.owner_id = w.me) or exists (
            select from task t where t.event_id = h.event_id and w.me in (t.owner_id, t.asked_by))
            or exists (select from chat_member m where m.thread_id = h.id and m.staff_id = w.me and m.left_at is null)))
      or (h.kind = 'task' and internal.task_open_to_me(h.task_id))))
$$;

-- A system line in a thread (a task moved, a task made), written by the person who did it.
create or replace function internal.chat_line(p_thread uuid, p_body text, p_task uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into chat_message (tenant_id, thread_id, author_id, kind, body, task_id)
  select h.tenant_id, h.id, internal.work_me(), 'system', left(p_body, 4000), p_task from chat_thread h where h.id = p_thread;
  update chat_thread set last_at = clock_timestamp() where id = p_thread;
$$;

-- The thread of a class, an event or a task, made on first use; Staff notices; or nothing when the person may not see it.
create or replace function public.chat_for(p_kind text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v uuid;
begin
  if p_kind = 'notices' then
    insert into chat_thread (tenant_id, kind, title) values (v_tenant, 'notices', 'Staff notices') on conflict do nothing;
    select id into v from chat_thread where tenant_id = v_tenant and kind = 'notices';
    return v;
  elsif p_kind = 'class' then
    if not exists (select from school_class where id = p_id and tenant_id = v_tenant) then return null; end if;
    insert into chat_thread (tenant_id, kind, school_class_id) values (v_tenant, 'class', p_id) on conflict do nothing;
    select id into v from chat_thread where kind = 'class' and school_class_id = p_id;
  elsif p_kind = 'event' then
    if not internal.event_open_to_me(p_id) then return null; end if;
    insert into chat_thread (tenant_id, kind, event_id) values (v_tenant, 'event', p_id) on conflict do nothing;
    select id into v from chat_thread where kind = 'event' and event_id = p_id;
  elsif p_kind = 'task' then
    if not internal.task_open_to_me(p_id) then return null; end if;
    insert into chat_thread (tenant_id, kind, task_id) values (v_tenant, 'task', p_id) on conflict do nothing;
    select id into v from chat_thread where kind = 'task' and task_id = p_id;
  else
    raise exception 'no such chat';
  end if;
  return case when internal.chat_open_to_me(v) then v end;
end $$;

-- ------------------------------------------------------------------ playbooks

create or replace function public.playbooks_list()
returns table (id uuid, name text, kind text, purpose text, keeper_id uuid, keeper text, steps integer, docs integer,
               used integer, last_used date, updated_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.name, p.kind, p.purpose, p.keeper_id, ps.name,
         (select count(*)::integer from playbook_step s where s.playbook_id = p.id and s.removed_at is null),
         (select count(distinct d ->> 'document_id')::integer from playbook_step s, jsonb_array_elements(s.docs) d
           where s.playbook_id = p.id and s.removed_at is null),
         (select count(*)::integer from school_event e where e.playbook_id = p.id and e.state <> 'cancelled'),
         (select max(e.on_date) from school_event e where e.playbook_id = p.id and e.state <> 'cancelled'),
         p.updated_at
  from playbook p left join pii.staff ps on ps.staff_id = p.keeper_id
  where p.tenant_id = public.my_tenant() and p.removed_at is null and internal.work_me() is not null
  order by p.name
$$;

create or replace function public.playbook_steps(p_playbook uuid)
returns table (id uuid, ord integer, title text, role_code text, role_label text, days_before integer, instructions text,
               dos text[], donts text[], docs jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, s.ord, s.title, s.role_code, r.label, s.days_before, s.instructions, s.dos, s.donts,
         coalesce((select jsonb_agg(d || jsonb_build_object('title', doc.title) order by n)
                   from jsonb_array_elements(s.docs) with ordinality x(d, n)
                   left join document doc on doc.id = (d ->> 'document_id')::uuid), '[]')
  from playbook p join playbook_step s on s.playbook_id = p.id and s.removed_at is null
  left join role r on r.tenant_id = s.tenant_id and r.code = s.role_code
  where p.id = p_playbook and p.tenant_id = public.my_tenant() and p.removed_at is null and internal.work_me() is not null
  order by s.days_before desc, s.ord
$$;

-- The caller's staff id when they keep this playbook (or any, with the right `playbooks`).
create or replace function internal.playbook_keeper(p_playbook uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid := internal.work_need();
begin
  if 'playbooks' = any (public.my_rights())
     or exists (select from playbook where id = p_playbook and keeper_id = v) then return v; end if;
  raise exception 'only the playbook''s keeper can change it';
end $$;

-- A new playbook (p_id null) or a playbook's words and keeper.
create or replace function public.playbook_save(p_id uuid, p_name text, p_kind text, p_purpose text, p_keeper uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid; v_tenant uuid := public.my_tenant(); v uuid := p_id;
begin
  if btrim(coalesce(p_name, '')) = '' then raise exception 'give the playbook a name'; end if;
  if p_keeper is not null and not exists (select from staff where id = p_keeper and tenant_id = v_tenant and active) then
    raise exception 'the keeper is not on the staff';
  end if;
  if v is null then
    v_me := internal.work_need();
    if not 'playbooks' = any (public.my_rights()) then raise exception 'only someone who keeps playbooks can make one'; end if;
    insert into playbook (tenant_id, name, kind, purpose, keeper_id)
    values (v_tenant, btrim(p_name), coalesce(p_kind, 'event'), nullif(btrim(coalesce(p_purpose, '')), ''), coalesce(p_keeper, v_me))
    returning id into v;
  else
    perform internal.playbook_keeper(v);
    update playbook set name = btrim(p_name), kind = coalesce(p_kind, kind), purpose = nullif(btrim(coalesce(p_purpose, '')), ''),
           keeper_id = coalesce(p_keeper, keeper_id), updated_at = now()
    where id = v and tenant_id = v_tenant and removed_at is null;
    if not found then raise exception 'that playbook was not found'; end if;
  end if;
  return v;
end $$;

-- A new step (p_step null) or a step's words. `p_docs` is [{"document_id": "…", "need": "must_send|reference|fill_in"}].
create or replace function public.playbook_step_save(p_step uuid, p_playbook uuid, p_ord integer, p_title text, p_role text,
                                                     p_days_before integer, p_instructions text, p_dos text[], p_donts text[],
                                                     p_docs jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v uuid := p_step;
begin
  perform internal.playbook_keeper(p_playbook);
  if btrim(coalesce(p_title, '')) = '' then raise exception 'say what the step is'; end if;
  if p_role is not null and not exists (select from role where tenant_id = v_tenant and code = p_role) then
    raise exception 'that role is not one of the school''s';
  end if;
  if exists (select from jsonb_array_elements(coalesce(p_docs, '[]')) d
             where d ->> 'need' not in ('must_send', 'reference', 'fill_in')
                or not exists (select from document x where x.id = (d ->> 'document_id')::uuid and x.tenant_id = v_tenant
                               and x.removed_at is null)) then
    raise exception 'a document chosen is not in the library';
  end if;
  if v is null then
    insert into playbook_step (tenant_id, playbook_id, ord, title, role_code, days_before, instructions, dos, donts, docs)
    values (v_tenant, p_playbook, coalesce(p_ord, (select count(*) from playbook_step where playbook_id = p_playbook)),
            btrim(p_title), p_role, coalesce(p_days_before, 0), nullif(btrim(coalesce(p_instructions, '')), ''),
            coalesce(p_dos, '{}'), coalesce(p_donts, '{}'), coalesce(p_docs, '[]'))
    returning id into v;
  else
    update playbook_step set ord = coalesce(p_ord, ord), title = btrim(p_title), role_code = p_role,
           days_before = coalesce(p_days_before, days_before), instructions = nullif(btrim(coalesce(p_instructions, '')), ''),
           dos = coalesce(p_dos, '{}'), donts = coalesce(p_donts, '{}'), docs = coalesce(p_docs, '[]'), updated_at = now()
    where id = v and playbook_id = p_playbook and removed_at is null;
    if not found then raise exception 'that step was not found'; end if;
  end if;
  update playbook set updated_at = now() where id = p_playbook;
  return v;
end $$;

-- A step or a playbook taken away; its rows stay (tasks made from them keep their copy).
create or replace function public.playbook_remove(p_playbook uuid, p_step uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.playbook_keeper(p_playbook);
  if p_step is not null then
    update playbook_step set removed_at = now() where id = p_step and playbook_id = p_playbook and removed_at is null;
  else
    update playbook set removed_at = now() where id = p_playbook and tenant_id = public.my_tenant() and removed_at is null;
  end if;
  if not found then raise exception 'that was not found'; end if;
end $$;

-- ------------------------------------------------------------------ events

create or replace function public.events_list()
returns table (id uuid, name text, on_date date, state text, owner_id uuid, owner text, playbook text, tasks integer,
               done integer, late integer, no_owner integer, next_title text, next_due date)
language sql stable security definer set search_path = public, pg_temp as $$
  select e.id, e.name, e.on_date, e.state, e.owner_id, ps.name, p.name,
         count(t.id)::integer, count(t.id) filter (where t.state = 'done')::integer,
         count(t.id) filter (where t.state <> 'done' and t.due_on < internal.school_day(e.tenant_id, now()))::integer,
         count(t.id) filter (where t.state <> 'done' and t.owner_id is null)::integer,
         (array_agg(t.title order by t.due_on, t.title) filter (where t.state <> 'done' and t.due_on is not null))[1],
         min(t.due_on) filter (where t.state <> 'done')
  from school_event e
  left join pii.staff ps on ps.staff_id = e.owner_id
  left join playbook p on p.id = e.playbook_id
  left join task t on t.event_id = e.id
  where e.tenant_id = public.my_tenant() and internal.work_me() is not null
  group by e.id, ps.name, p.name
  order by (e.state = 'planning') desc, e.on_date
$$;

-- What a new event would hold, before it is made: one row a step (of the playbook, or a task of the earlier event), its due
-- date counted back from the event's date (school days are not skipped: a Sunday is moved to the Saturday before), and who
-- it would go to: the one active person holding the step's role, else nobody.
create or replace function public.event_preview(p_playbook uuid, p_from_event uuid, p_on date)
returns table (step_id uuid, task_id uuid, title text, role_code text, role_label text, days_before integer, due_on date,
               owner_id uuid, owner text)
language sql stable security definer set search_path = public, pg_temp as $$
  with src as (
    select s.id as step_id, null::uuid as task_id, s.title, s.role_code, s.days_before, s.ord
    from playbook_step s join playbook p on p.id = s.playbook_id
    where p_playbook is not null and s.playbook_id = p_playbook and s.removed_at is null and p.tenant_id = public.my_tenant()
    union all
    select t.step_id, t.id, t.title, (select s.role_code from playbook_step s where s.id = t.step_id),
           coalesce(t.days_before, e.on_date - t.due_on, 0), 0
    from task t join school_event e on e.id = t.event_id
    where p_playbook is null and p_from_event is not null and t.event_id = p_from_event and e.tenant_id = public.my_tenant()
  ), holder as (
    select r.code, (array_agg(s.id))[1] as staff_id, count(*) as n
    from role r join staff s on s.tenant_id = r.tenant_id and s.active and (s.role_code = r.code or exists (
      select from staff_role_grant g where g.staff_id = s.id and g.role_code = r.code
      and g.valid_from <= internal.school_day(r.tenant_id, now()) and (g.valid_to is null or g.valid_to > internal.school_day(r.tenant_id, now()))))
    where r.tenant_id = public.my_tenant()
    group by r.code
  )
  select src.step_id, src.task_id, src.title, src.role_code, r.label, src.days_before,
         (case when extract(isodow from p_on - src.days_before) = 7 then p_on - src.days_before - 1 else p_on - src.days_before end)::date,
         case when h.n = 1 then h.staff_id end, case when h.n = 1 then ps.name end
  from src
  left join role r on r.tenant_id = public.my_tenant() and r.code = src.role_code
  left join holder h on h.code = src.role_code
  left join pii.staff ps on ps.staff_id = h.staff_id and h.n = 1
  where internal.work_me() is not null
  order by src.days_before desc, src.ord, src.title
$$;

-- A new event and its tasks. `p_assign` is [{"step_id"|"task_id": "…", "owner_id": "…" or null, "title": "…"}] in the
-- order of the preview: the person who makes it has changed what they wanted. Every task keeps its step's instructions.
create or replace function public.event_make(p_name text, p_on date, p_owner uuid, p_playbook uuid, p_from_event uuid,
                                             p_assign jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v uuid; r record; a jsonb;
begin
  if not 'events' = any (public.my_rights()) then raise exception 'only someone who runs events can make one'; end if;
  if btrim(coalesce(p_name, '')) = '' or p_on is null then raise exception 'give the event a name and a date'; end if;
  if not exists (select from staff where id = p_owner and tenant_id = v_tenant and active) then
    raise exception 'choose who owns the event';
  end if;
  insert into school_event (tenant_id, name, on_date, owner_id, playbook_id, from_event_id, made_by)
  values (v_tenant, btrim(p_name), p_on, p_owner, p_playbook, p_from_event, v_me) returning id into v;
  for r in select * from public.event_preview(p_playbook, p_from_event, p_on) loop
    select x into a from jsonb_array_elements(coalesce(p_assign, '[]')) x
    where (x ->> 'step_id')::uuid is not distinct from r.step_id and (r.task_id is null or (x ->> 'task_id')::uuid = r.task_id)
    limit 1;
    if a is not null and (a ->> 'skip')::boolean then continue; end if;
    insert into task (tenant_id, title, owner_id, asked_by, due_on, event_id, step_id, days_before, how, docs, source)
    select v_tenant, coalesce(nullif(btrim(a ->> 'title'), ''), r.title),
           case when a ? 'owner_id' then (a ->> 'owner_id')::uuid else r.owner_id end,
           p_owner, r.due_on, v, r.step_id, r.days_before,
           case when s.id is not null then jsonb_build_object('instructions', s.instructions, 'dos', to_jsonb(s.dos),
                  'donts', to_jsonb(s.donts), 'playbook', pb.name, 'keeper', kp.name) end,
           coalesce((select jsonb_agg(d || jsonb_build_object('title', doc.title))
                     from jsonb_array_elements(s.docs) d join document doc on doc.id = (d ->> 'document_id')::uuid), '[]'),
           'event'
    from (select 1) one
    left join playbook_step s on s.id = r.step_id
    left join playbook pb on pb.id = s.playbook_id
    left join pii.staff kp on kp.staff_id = pb.keeper_id;
  end loop;
  return v;
end $$;

-- An event's words, date, owner or state. A new date moves every task not done by the same days.
create or replace function public.event_set(p_event uuid, p_name text, p_on date, p_owner uuid, p_state text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old date;
begin
  perform internal.work_need();
  if not internal.work_runs(p_event) then raise exception 'only who runs the event can change it'; end if;
  select on_date into v_old from school_event where id = p_event and tenant_id = public.my_tenant() for update;
  if not found then raise exception 'that event was not found'; end if;
  if p_on is not null and p_on <> v_old then
    update task set due_on = due_on + (p_on - v_old), updated_at = now()
    where event_id = p_event and state <> 'done' and due_on is not null;
  end if;
  update school_event set name = coalesce(nullif(btrim(p_name), ''), name), on_date = coalesce(p_on, on_date),
         owner_id = coalesce(p_owner, owner_id), state = coalesce(p_state, state), updated_at = now()
  where id = p_event;
end $$;

-- ------------------------------------------------------------------ tasks

-- One row a task, for the lists: On me (p_scope 'mine'), what I asked of others ('asked'), an event's tasks ('event'),
-- everything open in the school ('all', right `events`).
create or replace function public.tasks_list(p_scope text, p_event uuid)
returns table (id uuid, title text, owner_id uuid, owner text, asked_by uuid, asker text, due_on date, due_time time,
               state text, urgent boolean, event_id uuid, event text, days_before integer, has_how boolean,
               docs integer, must_send integer, messages integer, source text, done_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.title, t.owner_id, po.name, t.asked_by, pa.name, t.due_on, t.due_time, t.state, t.urgent, t.event_id, e.name,
         t.days_before, t.how is not null, jsonb_array_length(t.docs),
         (select count(*)::integer from jsonb_array_elements(t.docs) d where d ->> 'need' = 'must_send'),
         (select count(*)::integer from chat_thread h join chat_message m on m.thread_id = h.id
           where h.task_id = t.id and m.kind = 'text' and m.withdrawn_at is null),
         t.source, t.done_at, t.updated_at
  from task t
  left join school_event e on e.id = t.event_id
  left join pii.staff po on po.staff_id = t.owner_id
  left join pii.staff pa on pa.staff_id = t.asked_by
  cross join lateral (select internal.work_me() as me) w
  where t.tenant_id = public.my_tenant() and w.me is not null and (
        (p_scope = 'mine' and t.owner_id = w.me and (t.state <> 'done' or t.done_at > now() - interval '1 day'))
     or (p_scope = 'asked' and t.asked_by = w.me and t.owner_id is distinct from w.me and t.state <> 'done')
     or (p_scope = 'event' and t.event_id = p_event)
     or (p_scope = 'all' and 'events' = any (public.my_rights()) and t.state <> 'done'))
  order by t.state = 'done', t.urgent desc, t.due_on nulls last, t.due_time nulls last, t.title
$$;

-- One task in full: what tasks_list gives, with the instructions, the documents and the chat's id.
create or replace function public.task_get(p_task uuid)
returns table (id uuid, title text, owner_id uuid, owner text, asked_by uuid, asker text, due_on date, due_time time,
               state text, urgent boolean, event_id uuid, event text, how jsonb, docs jsonb, sent_docs uuid[], done_note text,
               done_at timestamptz, may_run boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.title, t.owner_id, po.name, t.asked_by, pa.name, t.due_on, t.due_time, t.state, t.urgent, t.event_id, e.name,
         t.how, t.docs, t.sent_docs, t.done_note, t.done_at,
         t.asked_by = internal.work_me() or (t.event_id is not null and internal.work_runs(t.event_id))
           or 'events' = any (public.my_rights())
  from task t
  left join school_event e on e.id = t.event_id
  left join pii.staff po on po.staff_id = t.owner_id
  left join pii.staff pa on pa.staff_id = t.asked_by
  where t.id = p_task and internal.task_open_to_me(t.id)
$$;

-- A new task. Anyone with Work may ask anyone; only `events` (or the event's owner) may mark it urgent or put it in an event.
create or replace function public.task_add(p_title text, p_owner uuid, p_due_on date, p_due_time time, p_event uuid,
                                           p_urgent boolean, p_message uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v uuid; v_thread uuid;
begin
  if btrim(coalesce(p_title, '')) = '' then raise exception 'say what needs doing'; end if;
  if p_owner is not null and not exists (select from staff where id = p_owner and tenant_id = v_tenant and active) then
    raise exception 'that person is not on the staff';
  end if;
  if p_event is not null and not internal.work_runs(p_event)
     and not exists (select from task where event_id = p_event and owner_id = v_me) then
    raise exception 'only people working on the event can add to it';
  end if;
  if coalesce(p_urgent, false) and not ('events' = any (public.my_rights()) or (p_event is not null and internal.work_runs(p_event))) then
    raise exception 'only an event''s owner or someone who runs events can mark a task urgent';
  end if;
  if p_message is not null then
    select m.thread_id into v_thread from chat_message m where m.id = p_message and internal.chat_open_to_me(m.thread_id);
    if v_thread is null then raise exception 'that message was not found'; end if;
  end if;
  insert into task (tenant_id, title, owner_id, asked_by, due_on, due_time, event_id, urgent, source, from_message_id,
                    days_before)
  values (v_tenant, btrim(p_title), p_owner, v_me, p_due_on, p_due_time, p_event, coalesce(p_urgent, false),
          case when p_message is not null then 'chat' else 'person' end, p_message,
          (select e.on_date - p_due_on from school_event e where e.id = p_event))
  returning id into v;
  if v_thread is not null then
    update chat_message set task_id = v where id = p_message and task_id is null;
    perform internal.chat_line(v_thread, 'Task made: ' || btrim(p_title), v);
  end if;
  return v;
end $$;

-- A task's fields: keys present in p_set change (title, owner_id, due_on, due_time, state, urgent). The owner may move the
-- state and their own due date; who asked or runs the event may change anything. `done` goes through task_done.
create or replace function public.task_set(p_task uuid, p_set jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); t task; v_runs boolean; v_thread uuid; v_line text;
begin
  select * into t from task where id = p_task and tenant_id = public.my_tenant() for update;
  if not found or not internal.task_open_to_me(p_task) then raise exception 'that task was not found'; end if;
  v_runs := t.asked_by = v_me or (t.event_id is not null and internal.work_runs(t.event_id)) or 'events' = any (public.my_rights());
  if not v_runs and (t.owner_id is distinct from v_me
                     or p_set ?| array['title', 'owner_id', 'urgent']) then
    raise exception 'only who asked for this task, or runs its event, can change that';
  end if;
  if p_set ? 'state' and p_set ->> 'state' = 'done' then raise exception 'use Done'; end if;
  if p_set ? 'owner_id' and p_set ->> 'owner_id' is not null
     and not exists (select from staff where id = (p_set ->> 'owner_id')::uuid and tenant_id = t.tenant_id and active) then
    raise exception 'that person is not on the staff';
  end if;
  update task set
    title = case when p_set ? 'title' then btrim(p_set ->> 'title') else title end,
    owner_id = case when p_set ? 'owner_id' then (p_set ->> 'owner_id')::uuid else owner_id end,
    due_on = case when p_set ? 'due_on' then (p_set ->> 'due_on')::date else due_on end,
    due_time = case when p_set ? 'due_time' then (p_set ->> 'due_time')::time else due_time end,
    days_before = case when p_set ? 'due_on' and event_id is not null
                       then (select e.on_date - (p_set ->> 'due_on')::date from school_event e where e.id = event_id) else days_before end,
    state = case when p_set ? 'state' then p_set ->> 'state' else state end,
    done_at = case when p_set ? 'state' then null else done_at end,
    done_by = case when p_set ? 'state' then null else done_by end,
    urgent = case when p_set ? 'urgent' then (p_set ->> 'urgent')::boolean else urgent end,
    alerted = case when p_set ? 'owner_id' or p_set ? 'urgent' or p_set ? 'due_on' then '{}' else alerted end,
    seen_at = case when p_set ? 'owner_id' then null else seen_at end,
    updated_at = now()
  where id = p_task;
  select id into v_thread from chat_thread where task_id = p_task;
  if v_thread is not null then
    v_line := concat_ws(' · ',
      case when p_set ? 'state' then 'moved to ' || (p_set ->> 'state') end,
      case when p_set ? 'owner_id' then 'given to ' || coalesce((select name from pii.staff where staff_id = (p_set ->> 'owner_id')::uuid), 'nobody') end,
      case when p_set ? 'due_on' then 'due ' || coalesce(to_char((p_set ->> 'due_on')::date, 'DD Mon'), 'whenever') end,
      case when p_set ? 'urgent' then case when (p_set ->> 'urgent')::boolean then 'marked urgent' else 'no longer urgent' end end);
    if v_line <> '' then perform internal.chat_line(v_thread, v_line, p_task); end if;
  end if;
end $$;

-- Done: every must-send document ticked as sent, or a reason written.
create or replace function public.task_done(p_task uuid, p_sent uuid[], p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); t task; v_missing integer; v_thread uuid;
begin
  select * into t from task where id = p_task and tenant_id = public.my_tenant() for update;
  if not found or not internal.task_open_to_me(p_task) then raise exception 'that task was not found'; end if;
  if t.owner_id is distinct from v_me and not (t.asked_by = v_me or (t.event_id is not null and internal.work_runs(t.event_id))
                                               or 'events' = any (public.my_rights())) then
    raise exception 'only the task''s owner, or who asked for it, can mark it done';
  end if;
  select count(*) into v_missing from jsonb_array_elements(t.docs) d
  where d ->> 'need' = 'must_send' and not (d ->> 'document_id')::uuid = any (coalesce(p_sent, '{}'));
  if v_missing > 0 and btrim(coalesce(p_note, '')) = '' then
    raise exception 'tick each document that must go out, or say why it did not';
  end if;
  update task set state = 'done', done_at = now(), done_by = v_me, sent_docs = coalesce(p_sent, '{}'),
         done_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_task;
  select id into v_thread from chat_thread where task_id = p_task;
  if v_thread is not null then perform internal.chat_line(v_thread, 'Done', p_task); end if;
end $$;

-- The owner opened it: an urgent task's WhatsApp fallback is not sent once seen.
create or replace function public.task_seen(p_task uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update task set seen_at = now() where id = p_task and owner_id = internal.work_me() and seen_at is null;
$$;

-- Several tasks at once (an event's select bar): the same change to each, by who runs the event. Returns how many changed;
-- Done skips a task with a must-send document (the page says how many were left to open one by one).
create or replace function public.tasks_bulk(p_tasks uuid[], p_set jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; n integer := 0; v_shift integer := (p_set ->> 'shift_days')::integer;
begin
  perform internal.work_need();
  foreach v in array coalesce(p_tasks, '{}') loop
    if p_set ? 'done' then
      -- a task with a document that must go out is left for its own Done, where each one is ticked
      if exists (select from task t, jsonb_array_elements(t.docs) d where t.id = v and d ->> 'need' = 'must_send') then
        continue;
      end if;
      perform public.task_done(v, '{}', null);
    elsif v_shift is not null then
      perform public.task_set(v, jsonb_build_object('due_on', (select due_on + v_shift from task where id = v)));
    else
      perform public.task_set(v, p_set);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ chat

-- Every thread the person reads that has a message, or is theirs (direct, room): newest first, with unread counts.
create or replace function public.chats_list()
returns table (id uuid, kind text, title text, last_at timestamptz, last_line text, last_by text, unread integer,
               mentions_me integer, school_class_id uuid, event_id uuid, task_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select internal.work_me() as id)
  select h.id, h.kind,
         coalesce(h.title, case h.kind when 'class' then (select internal.class_label(c.grade_code, c.section) from school_class c where c.id = h.school_class_id)
                                       when 'event' then (select e.name from school_event e where e.id = h.event_id)
                                       when 'task' then (select t.title from task t where t.id = h.task_id)
                                       when 'direct' then (select ps.name from chat_member m join pii.staff ps on ps.staff_id = m.staff_id
                                                           where m.thread_id = h.id and m.staff_id <> me.id limit 1) end),
         h.last_at, lm.body, lp.name,
         (select count(*)::integer from chat_message m where m.thread_id = h.id and m.kind = 'text' and m.withdrawn_at is null
            and m.author_id is distinct from me.id and m.created_at > coalesce(cm.read_upto, cm.joined_at, '-infinity')),
         (select count(*)::integer from chat_message m where m.thread_id = h.id and me.id = any (m.mentions)
            and m.created_at > coalesce(cm.read_upto, '-infinity')),
         h.school_class_id, h.event_id, h.task_id
  from me
  join chat_thread h on h.tenant_id = public.my_tenant()
  left join chat_member cm on cm.thread_id = h.id and cm.staff_id = me.id
  left join lateral (select m.body, m.author_id from chat_message m where m.thread_id = h.id and m.withdrawn_at is null
                     order by m.created_at desc limit 1) lm on true
  left join pii.staff lp on lp.staff_id = lm.author_id
  where me.id is not null and (h.last_at is not null or h.kind in ('direct', 'room', 'notices'))
    and internal.chat_open_to_me(h.id)
  order by h.last_at desc nulls last
$$;

-- A thread's messages, newest last, older than p_before when given (scrolling back), and the newest stamp read.
create or replace function public.chat_messages(p_thread uuid, p_before timestamptz, p_limit integer)
returns table (id uuid, author_id uuid, author text, kind text, body text, files jsonb, mentions uuid[], task_id uuid,
               task_title text, task_state text, created_at timestamptz, withdrawn boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select * from (
    select m.id, m.author_id, ps.name, m.kind, case when m.withdrawn_at is null then m.body else '' end,
           case when m.withdrawn_at is null then m.files else '[]' end, m.mentions, m.task_id, t.title, t.state,
           m.created_at, m.withdrawn_at is not null
    from chat_message m
    left join pii.staff ps on ps.staff_id = m.author_id
    left join task t on t.id = m.task_id
    left join chat_thread h on h.id = m.thread_id
    left join chat_member cm on cm.thread_id = m.thread_id and cm.staff_id = internal.work_me()
    where m.thread_id = p_thread and internal.chat_open_to_me(p_thread)
      and (p_before is null or m.created_at < p_before)
      -- a newcomer to a room reads from when they joined (Argus 0126); work threads show their whole history
      and (h.kind not in ('room') or m.created_at >= coalesce(cm.joined_at, '-infinity'))
    order by m.created_at desc
    limit least(coalesce(p_limit, 60), 200)) x
  order by created_at
$$;

-- A message. A mention in a task or event thread brings the person in (Argus 0156); `p_files` is
-- [{"path", "name", "mime", "size"}] already put in storage by the site.
create or replace function public.chat_send(p_thread uuid, p_body text, p_files jsonb, p_mentions uuid[], p_client_key text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v uuid; h chat_thread; m uuid;
begin
  select * into h from chat_thread where id = p_thread and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(p_thread) then raise exception 'that chat was not found'; end if;
  if h.kind = 'notices' and not 'events' = any (public.my_rights()) then
    raise exception 'only leaders post in Staff notices';
  end if;
  if exists (select from jsonb_array_elements(coalesce(p_files, '[]')) f
             where coalesce(f ->> 'path', '') !~ ('^' || h.tenant_id::text || '/') or (f ->> 'size')::bigint > 26214400) then
    raise exception 'a file is not one of this school''s uploads';
  end if;
  insert into chat_message (tenant_id, thread_id, author_id, body, files, mentions, client_key)
  values (h.tenant_id, p_thread, v_me, coalesce(p_body, ''), coalesce(p_files, '[]'),
          array(select distinct x from unnest(coalesce(p_mentions, '{}')) x
                join staff s on s.id = x and s.tenant_id = h.tenant_id and s.active), p_client_key)
  on conflict (thread_id, client_key) where client_key is not null do nothing
  returning id into v;
  if v is null then
    select id into v from chat_message where thread_id = p_thread and client_key = p_client_key;
    return v;
  end if;
  update chat_thread set last_at = clock_timestamp() where id = p_thread;
  insert into chat_member (thread_id, staff_id, tenant_id, read_upto) values (p_thread, v_me, h.tenant_id, clock_timestamp())
  on conflict (thread_id, staff_id) do update set read_upto = clock_timestamp(), left_at = null, updated_at = now();
  if h.kind in ('task', 'event') then
    foreach m in array coalesce(p_mentions, '{}') loop
      insert into chat_member (thread_id, staff_id, tenant_id)
      select p_thread, s.id, h.tenant_id from staff s where s.id = m and s.tenant_id = h.tenant_id and s.active
      on conflict (thread_id, staff_id) do update set left_at = null;
    end loop;
  end if;
  return v;
end $$;

-- Read up to now.
create or replace function public.chat_read(p_thread uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need();
begin
  if not internal.chat_open_to_me(p_thread) then return; end if;
  insert into chat_member (thread_id, staff_id, tenant_id, read_upto) values (p_thread, v_me, public.my_tenant(), clock_timestamp())
  on conflict (thread_id, staff_id) do update set read_upto = clock_timestamp(), updated_at = now();
end $$;

-- The direct chat with one person, made on first use.
create or replace function public.chat_direct(p_staff uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v_key text; v uuid;
begin
  if p_staff = v_me or not exists (select from staff where id = p_staff and tenant_id = v_tenant and active) then
    raise exception 'choose someone else on the staff';
  end if;
  v_key := least(v_me::text, p_staff::text) || ':' || greatest(v_me::text, p_staff::text);
  insert into chat_thread (tenant_id, kind, direct_key, made_by) values (v_tenant, 'direct', v_key, v_me) on conflict do nothing;
  select id into v from chat_thread where tenant_id = v_tenant and kind = 'direct' and direct_key = v_key;
  insert into chat_member (thread_id, staff_id, tenant_id) values (v, v_me, v_tenant), (v, p_staff, v_tenant)
  on conflict do nothing;
  return v;
end $$;

-- A room (right `events`), or its people: added from now, or taken off.
create or replace function public.chat_room(p_thread uuid, p_title text, p_add uuid[], p_remove uuid[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_tenant uuid := public.my_tenant(); v uuid := p_thread;
begin
  if v is null then
    if not 'events' = any (public.my_rights()) then raise exception 'only leaders make rooms'; end if;
    if btrim(coalesce(p_title, '')) = '' then raise exception 'give the room a name'; end if;
    insert into chat_thread (tenant_id, kind, title, made_by) values (v_tenant, 'room', btrim(p_title), v_me) returning id into v;
    insert into chat_member (thread_id, staff_id, tenant_id, is_admin) values (v, v_me, v_tenant, true);
  elsif not ('events' = any (public.my_rights()) or exists (select from chat_member where thread_id = v and staff_id = v_me
                                                           and is_admin and left_at is null)) then
    raise exception 'only the room''s admin can change who is in it';
  end if;
  if p_title is not null and p_thread is not null then
    update chat_thread set title = btrim(p_title), updated_at = now() where id = v and kind = 'room';
  end if;
  insert into chat_member (thread_id, staff_id, tenant_id)
  select v, s.id, v_tenant from staff s where s.id = any (coalesce(p_add, '{}')) and s.tenant_id = v_tenant and s.active
  on conflict (thread_id, staff_id) do update set left_at = null, joined_at = now(), updated_at = now();
  update chat_member set left_at = now(), updated_at = now()
  where thread_id = v and staff_id = any (coalesce(p_remove, '{}')) and left_at is null;
  return v;
end $$;

-- The people of a thread, for its info panel and the @ list.
create or replace function public.chat_people(p_thread uuid)
returns table (staff_id uuid, name text, is_admin boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with h as (select * from chat_thread where id = p_thread and internal.chat_open_to_me(p_thread))
  select s.id, ps.name, coalesce(cm.is_admin, false)
  from h
  join staff s on s.tenant_id = h.tenant_id and s.active
  join pii.staff ps on ps.staff_id = s.id
  left join chat_member cm on cm.thread_id = h.id and cm.staff_id = s.id and cm.left_at is null
  where cm.staff_id is not null
     or h.kind = 'notices'
     or (h.kind = 'class' and exists (select from staff_role_grant g where g.staff_id = s.id and g.school_class_id = h.school_class_id
          and g.valid_from <= internal.school_day(h.tenant_id, now()) and (g.valid_to is null or g.valid_to > internal.school_day(h.tenant_id, now()))))
     or (h.kind = 'event' and (exists (select from school_event e where e.id = h.event_id and e.owner_id = s.id)
          or exists (select from task t where t.event_id = h.event_id and s.id in (t.owner_id, t.asked_by))))
     or (h.kind = 'task' and exists (select from task t where t.id = h.task_id and s.id in (t.owner_id, t.asked_by)))
  order by ps.name
$$;

-- The small poll an open page makes: the newest message stamp in each thread the person reads, since a moment.
create or replace function public.chat_since(p_after timestamptz)
returns table (thread_id uuid, last_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select h.id, h.last_at from chat_thread h
  where h.tenant_id = public.my_tenant() and h.last_at > p_after and internal.chat_open_to_me(h.id)
$$;

-- ------------------------------------------------------------------ staff WhatsApp numbers (the morning note and urgent nudges)

-- pii.staff.phone was there from the start with no screen to fill it (1 of 21 on live, 18 Dec). Stored one way: +91 and ten digits.
-- `phone_ok_at` is when the person answered "yes" to the first WhatsApp: until then the note goes by email.
alter table pii.staff add column if not exists phone_ok_at timestamptz;

create or replace function internal.indian_mobile(p text) returns text
language sql immutable set search_path = pg_temp as $$
  select case
    when d ~ '^[6-9][0-9]{9}$' then '+91' || d
    when d ~ '^91[6-9][0-9]{9}$' then '+' || d
    when d ~ '^0[6-9][0-9]{9}$' then '+91' || substr(d, 2)
  end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x
$$;

-- A member of staff's number: their own, or anyone's for a person with the right `families` (who runs Staff).
create or replace function public.staff_phone(p_staff uuid)
returns table (phone text, phone_ok_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select ps.phone, ps.phone_ok_at from pii.staff ps
  where ps.staff_id = p_staff and ps.tenant_id = public.my_tenant()
    and (p_staff = public.current_staff() or 'families' = any (public.my_rights()))
$$;

-- Set or clear (empty) a number. Refuses anything that is not an Indian mobile number; a changed number is unconfirmed again.
create or replace function public.staff_phone_set(p_staff uuid, p_phone text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v text := internal.indian_mobile(p_phone);
begin
  if not (p_staff = public.current_staff() or 'families' = any (public.my_rights())) then
    raise exception 'Only the person themselves or whoever runs Staff can change this number';
  end if;
  if btrim(coalesce(p_phone, '')) <> '' and v is null then
    raise exception 'That is not a mobile number: give ten digits, with or without +91';
  end if;
  update pii.staff ps set phone = v,
         phone_ok_at = case when ps.phone is not distinct from v then ps.phone_ok_at end,
         updated_at = now()
  where ps.staff_id = p_staff and ps.tenant_id = public.my_tenant();
  if not found then raise exception 'No such member of staff'; end if;
  return v;
end $$;

-- ------------------------------------------------------------------ rights, switch, grants

update public.config c
set value = c.value || '[{"code": "work", "label": "See and do one''s own work", "group": "today", "sensitive": false},
                         {"code": "events", "label": "Run events and give work to anyone", "group": "setup", "sensitive": false},
                         {"code": "playbooks", "label": "Keep the playbooks", "group": "setup", "sensitive": false}]'::jsonb
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'work');

update role r set rights = array(select distinct x from unnest(r.rights || array['work']
    || case when r.code in ('owner', 'founder', 'coordinator', 'head') then array['events', 'playbooks'] else '{}'::text[] end) x order by x),
  updated_at = now()
where r.rights <> '{}' and not 'work' = any (r.rights);

-- A new school's roles start with them too (as 20270422090000 left it, with work/events/playbooks added).
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  teaching constant text[] := array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                    'tickets', 'timetable', 'today', 'work'];
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'curriculum_lead', 'Curriculum lead', 'campus', array['head', 'coordinator'], false, 15, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fee_terms', 'fees',
        'leave', 'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today', 'documents',
        'work', 'events', 'playbooks']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register',
        'documents', 'work']
      when r.code = 'curriculum_lead' then array['assessments', 'children', 'curriculum', 'leave', 'money', 'stock', 'timetable', 'today', 'work']
      when r.code in ('mentor', 'special_educator', 'curriculum_team') then teaching
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today', 'work']
      when r.access_group = 'own_classes' then teaching
      else array['leave', 'money', 'work'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup', 'documents', 'events', 'playbooks'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
    || case when r.code = 'head' then array['documents', 'events', 'playbooks'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

-- The pilot switch (ADR 0260): only these roles see Work until it is "all".
insert into config (tenant_id, key, value, description)
select t.id, 'work.on', '{"roles": ["owner", "founder", "coordinator", "head"]}'::jsonb,
       'Who sees Work (events, tasks, playbooks, chat; ADR 0260) while it is piloted: "roles" lists role codes, or is "all" for every member of staff with the right `work`.'
from tenant t
on conflict (tenant_id, key) do nothing;

revoke all on function internal.work_me(), internal.work_need(), internal.work_runs(uuid), internal.task_open_to_me(uuid),
  internal.event_open_to_me(uuid), internal.chat_open_to_me(uuid), internal.chat_line(uuid, text, uuid),
  internal.playbook_keeper(uuid),
  public.chat_for(text, uuid), public.playbooks_list(), public.playbook_steps(uuid),
  public.playbook_save(uuid, text, text, text, uuid),
  public.playbook_step_save(uuid, uuid, integer, text, text, integer, text, text[], text[], jsonb),
  public.playbook_remove(uuid, uuid), public.events_list(), public.event_preview(uuid, uuid, date),
  public.event_make(text, date, uuid, uuid, uuid, jsonb), public.event_set(uuid, text, date, uuid, text),
  public.tasks_list(text, uuid), public.task_get(uuid), public.task_add(text, uuid, date, time, uuid, boolean, uuid),
  public.task_set(uuid, jsonb), public.task_done(uuid, uuid[], text), public.task_seen(uuid), public.tasks_bulk(uuid[], jsonb),
  public.chats_list(), public.chat_messages(uuid, timestamptz, integer), public.chat_send(uuid, text, jsonb, uuid[], text),
  public.chat_read(uuid), public.chat_direct(uuid), public.chat_room(uuid, text, uuid[], uuid[]), public.chat_people(uuid),
  public.chat_since(timestamptz), public.staff_phone(uuid), public.staff_phone_set(uuid, text),
  internal.indian_mobile(text), public.work_open() from public;
revoke all on playbook, playbook_step, school_event, task, chat_thread, chat_member, chat_message from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site reads these tables as every public table (CP-27) but writes them only through the doors
    revoke insert, update, delete, truncate on playbook, playbook_step, school_event, task, chat_thread, chat_member, chat_message
      from app_web;
    grant execute on function public.chat_for(text, uuid), public.playbooks_list(), public.playbook_steps(uuid),
      public.playbook_save(uuid, text, text, text, uuid),
      public.playbook_step_save(uuid, uuid, integer, text, text, integer, text, text[], text[], jsonb),
      public.playbook_remove(uuid, uuid), public.events_list(), public.event_preview(uuid, uuid, date),
      public.event_make(text, date, uuid, uuid, uuid, jsonb), public.event_set(uuid, text, date, uuid, text),
      public.tasks_list(text, uuid), public.task_get(uuid), public.task_add(text, uuid, date, time, uuid, boolean, uuid),
      public.task_set(uuid, jsonb), public.task_done(uuid, uuid[], text), public.task_seen(uuid), public.tasks_bulk(uuid[], jsonb),
      public.chats_list(), public.chat_messages(uuid, timestamptz, integer), public.chat_send(uuid, text, jsonb, uuid[], text),
      public.chat_read(uuid), public.chat_direct(uuid), public.chat_room(uuid, text, uuid[], uuid[]), public.chat_people(uuid),
      public.chat_since(timestamptz), public.staff_phone(uuid), public.staff_phone_set(uuid, text),
      public.work_open() to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    -- the engine's ticker: late and urgent alerts, the morning note, pushes for new messages
    grant select on playbook, playbook_step, school_event, chat_thread, chat_member, chat_message to app_engine;
    grant select, update (alerted) on task to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on playbook, playbook_step, school_event, task, chat_thread, chat_member, chat_message from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on playbook, playbook_step, school_event, task, chat_thread, chat_member, chat_message from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'playbook', null, null, null, 'school_wide', 'how the school does a recurring job: a name, what it is for and who keeps it; no child, no family'),
  ('public', 'playbook_step', null, null, null, 'school_wide', 'a step of a playbook: what, which role, when, the instructions and the library documents it uses; no child, no family'),
  ('public', 'school_event', null, null, null, 'school_wide', 'an event the school runs: name, date, owner; no child, no family'),
  ('public', 'task', null, null, null, 'school_wide', 'a piece of staff work: what, whose, when, its state; staff by id, no child, no family; the site writes it only through the doors'),
  ('public', 'chat_thread', null, null, null, 'school_wide', 'a staff chat: its kind and what it belongs to (a class, an event, a task); the site writes it only through the doors'),
  ('public', 'chat_member', null, null, null, 'school_wide', 'who is in a direct chat or room and how far each person has read'),
  ('public', 'chat_message', null, null, null, 'school_wide', 'what staff wrote to each other and the files they attached; staff are told not to put children''s details here, and the site reads it only through chat_messages, which keeps to who may read each chat')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
