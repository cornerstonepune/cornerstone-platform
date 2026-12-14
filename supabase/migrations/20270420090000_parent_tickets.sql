-- Every parent message is a ticket with a level, an owner and a deadline (ADR 0232, Nimish 14 Dec 2026).
--
--   * `ticket`: one row per parent message waiting on the school (a WhatsApp chat, or a form a parent filled in). No name,
--     no phone, no words: the Chatwoot conversation number or the request's id, the class label, a type, a level 1-4, and
--     the times. `ticket_event` is its story, append-only (opened, parent wrote, typed, level up/down, replied, escalated,
--     resolved, reopened); an escalation step is recorded once (unique index), so a repeat tick is a no-op.
--   * `ticket_level` and `ticket_type` are rows the school edits (Setup > Tickets), never code: how long a level may wait,
--     on which clock, who owns it, who is told when it is late and how often, and when a quiet low ticket closes itself.
--     Seeded for each school, and for a new school by trigger. The two settings `tickets.default_level` and
--     `tickets.school_hours` are config rows seeded from supabase/seed/config.json.
--   * A form (`pii.parent_request`) opens its ticket by trigger, and its answer records 'replied' and 'resolved'. The
--     deadline itself (`reply_due`) is worked out by the engine's clock (engine/desk/clock.py), not here: a ticket whose
--     `reply_due` is null is one the engine's next tick prices.
--   * Who sees a ticket is who sees its chat today: the class's educators and the desk readers (`pii.my_ticket_classes`).
--     The website reads a ticket through `public.my_tickets()` and `public.ticket_story(ticket)`, which keep to the
--     caller's classes (the tables are school-wide rows, readable by the site like every table, so a page must use the
--     doors), and changes a ticket only through `public.ticket_set_type` and `public.ticket_set_level`: it can write
--     neither `ticket` nor `ticket_event`.
--   * `pii.ticket_alert_emails(tenant, roles)`: the engine's one door to the emails of the staff holding given roles today,
--     each read logged.
--
-- ADDITIVE ONLY: four new tables, their seeded rows, functions and access rows. Nothing is altered but a trigger added to
-- `pii.parent_request`. Written to run twice.

-- ------------------------------------------------------------------ the school's rows

create table if not exists ticket_level (
  tenant_id       uuid not null references tenant(id) on delete cascade,
  level           integer not null check (level between 1 and 4),
  label           text not null check (btrim(label) <> ''),
  reply_minutes   integer not null check (reply_minutes > 0),
  clock           text not null check (clock in ('school', 'always')),
  owner_role      text,                                    -- role.code; null = the class's educators
  escalate_roles  text[] not null default '{}',            -- role codes told when late; a code the school lacks is skipped
  repeat_minutes  integer check (repeat_minutes is null or repeat_minutes > 0),
  auto_close_days integer check (auto_close_days is null or auto_close_days > 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (tenant_id, level),
  foreign key (tenant_id, owner_role) references role (tenant_id, code)
);

create table if not exists ticket_type (
  tenant_id   uuid not null references tenant(id) on delete cascade,
  code        text not null check (code ~ '^[a-z][a-z0-9_]*$'),
  group_label text not null check (btrim(group_label) <> ''),
  label       text not null check (btrim(label) <> ''),
  level       integer not null,
  active      boolean not null default true,
  ord         integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, code),
  foreign key (tenant_id, level) references ticket_level (tenant_id, level)
);

-- ------------------------------------------------------------------ the tickets

create table if not exists ticket (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  source      text not null check (source in ('whatsapp', 'form')),
  conversation bigint check (conversation > 0),                          -- Chatwoot's id, for a chat
  request_id  uuid references pii.parent_request(id),                    -- for a form
  class_label text check (class_label is null or class_label like 'class-%'),  -- null = the office's
  type_code   text,                                                      -- null = not sorted yet
  level       integer not null check (level between 1 and 4),
  state       text not null default 'open' check (state in ('open', 'resolved')),
  opened_at   timestamptz not null default now(),
  reply_due   timestamptz,                                               -- null until the engine's clock prices it
  replied_at  timestamptz,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (tenant_id, type_code) references ticket_type (tenant_id, code),
  foreign key (tenant_id, level) references ticket_level (tenant_id, level),
  check ((source = 'whatsapp') = (conversation is not null)),
  check ((source = 'form') = (request_id is not null)),
  check ((state = 'resolved') = (resolved_at is not null))
);
-- one open ticket for a chat, and one for a request
create unique index if not exists ticket_open_chat on ticket (tenant_id, conversation)
  where state = 'open' and conversation is not null;
create unique index if not exists ticket_open_request on ticket (request_id)
  where state = 'open' and request_id is not null;
create index if not exists ticket_chat_idx on ticket (tenant_id, conversation) where conversation is not null;
create index if not exists ticket_due_idx on ticket (tenant_id, reply_due) where state = 'open';

create table if not exists ticket_event (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  ticket_id  uuid not null references ticket(id),
  kind       text not null check (kind in ('opened', 'parent_wrote', 'typed', 'level_up', 'level_down', 'replied',
                                           'escalated', 'resolved', 'reopened')),
  actor      text not null check (btrim(actor) <> ''),                   -- a staff name as signed, or 'engine'
  note       text check (note is null or btrim(note) <> ''),             -- a reason
  step       integer check (step >= 1),                                  -- the escalation number, else null
  sent_to    integer not null default 0 check (sent_to >= 0),            -- emails sent; 0 = email off or nobody holds the role
  at         timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'level_down' or note is not null),
  check ((kind = 'escalated') = (step is not null))
);
create unique index if not exists ticket_event_step on ticket_event (ticket_id, step) where kind = 'escalated';
create index if not exists ticket_event_ticket_idx on ticket_event (ticket_id, at);

drop trigger if exists ticket_event_kept on ticket_event;
create trigger ticket_event_kept before update or delete on ticket_event
  for each statement execute function internal.forbid_change();

-- ------------------------------------------------------------------ seeds

-- The class label the router writes (engine/desk/router.py class_label): "class-<grade>-<section>".
create or replace function internal.class_label(p_grade text, p_section text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select 'class-' || trim(both '-' from regexp_replace(lower(p_grade), '[^a-z0-9]+', '-', 'g'))
         || '-' || trim(both '-' from regexp_replace(lower(p_section), '[^a-z0-9]+', '-', 'g'))
$$;

-- The design draft's levels and the topics the desk knows today (the conversation dump replaces the types). A role the
-- school lacks is left out, never invented.
create or replace function internal.ticket_seed(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into ticket_level (tenant_id, level, label, reply_minutes, clock, owner_role, escalate_roles, repeat_minutes,
                            auto_close_days)
  select p_tenant, v.level, v.label, v.minutes, v.clock,
         (select r.code from role r where r.tenant_id = p_tenant and r.code = v.owner),
         array(select r.code from role r where r.tenant_id = p_tenant and r.code = any (v.escalate) order by r.code),
         v.repeat, v.close_days
  from (values
    (4, 'Urgent', 60,  'always', 'head',        array['founder'],     30,   null::int),
    (3, 'High',   120, 'school', 'coordinator', array['head'],        120,  null),
    (2, 'Normal', 600, 'school', null,          array['coordinator'], 240,  null),
    (1, 'Low',    600, 'school', null,          array[]::text[],      null, 3)
  ) v (level, label, minutes, clock, owner, escalate, repeat, close_days)
  on conflict (tenant_id, level) do nothing;

  insert into ticket_type (tenant_id, code, group_label, label, level, ord)
  select p_tenant, v.code, v.grp, v.label, v.level, v.ord
  from (values
    ('absence',    'Attendance', 'Absence',    2, 1),
    ('concern',    'Child',      'Concern',    3, 2),
    ('grievance',  'Complaints', 'Grievance',  4, 3),
    ('admissions', 'Admissions', 'Admissions', 1, 4),
    ('transport',  'Transport',  'Transport',  2, 5),
    ('events',     'Events',     'Events',     1, 6),
    ('other',      'Other',      'Other',      2, 7)
  ) v (code, grp, label, level, ord)
  on conflict (tenant_id, code) do nothing;
end $$;

create or replace function internal.ticket_seed_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.ticket_seed(new.id);
  return new;
end $$;

-- after the roles are made (same-event triggers fire in name order)
drop trigger if exists zz_ticket_seed on tenant;
create trigger zz_ticket_seed after insert on tenant for each row execute function internal.ticket_seed_on_new_school();

select internal.ticket_seed(id) from tenant;

-- ------------------------------------------------------------------ a form is a ticket

-- A request opens its ticket (type = its kind; the child's class today, or the parent's one class); its answer records
-- 'replied' and 'resolved' (ADR 0232 items 5 and 6). `reply_due` is left for the engine's clock.
create or replace function internal.ticket_from_request() returns trigger
language plpgsql security definer set search_path = public, pii, pg_temp as $$
declare
  v_code text; v_level integer; v_label text; v_today date; v_ticket uuid;
begin
  if tg_op = 'INSERT' then
    v_today := internal.school_day(new.tenant_id, now());
    select t.code, t.level into v_code, v_level from ticket_type t where t.tenant_id = new.tenant_id and t.code = new.kind;
    if v_level is null then
      select coalesce((select (c.value #>> '{}')::integer from config c
                       where c.tenant_id = new.tenant_id and c.key = 'tickets.default_level'), 2) into v_level;
    end if;
    if new.child_id is not null then
      select internal.class_label(sc.grade_code, sc.section) into v_label
      from enrolment e join school_class sc on sc.id = e.class_id
      where e.child_id = new.child_id and e.from_date <= v_today and (e.to_date is null or e.to_date > v_today)
      order by e.from_date desc limit 1;
    else
      select internal.class_label(sc.grade_code, sc.section) into v_label
      from school_class sc
      where sc.id = (select case when count(distinct x.class_id) = 1 and bool_and(x.class_id is not null)
                                 then min(x.class_id::text)::uuid end
                     from pii.parent_class(new.parent_id) x);
    end if;
    insert into ticket (tenant_id, source, request_id, class_label, type_code, level, opened_at)
    values (new.tenant_id, 'form', new.id, v_label, v_code, v_level, new.created_at)
    returning id into v_ticket;
    insert into ticket_event (tenant_id, ticket_id, kind, actor, at)
    values (new.tenant_id, v_ticket, 'opened', 'engine', new.created_at);
  elsif old.answered_at is null and new.answered_at is not null then
    select t.id into v_ticket from ticket t where t.request_id = new.id and t.state = 'open' for update;
    if v_ticket is not null then
      update ticket set replied_at = coalesce(replied_at, new.answered_at), state = 'resolved',
                        resolved_at = new.answered_at, updated_at = now()
      where id = v_ticket;
      insert into ticket_event (tenant_id, ticket_id, kind, actor, at)
      values (new.tenant_id, v_ticket, 'replied', coalesce(nullif(btrim(new.answered_by), ''), 'engine'), new.answered_at),
             (new.tenant_id, v_ticket, 'resolved', coalesce(nullif(btrim(new.answered_by), ''), 'engine'), new.answered_at);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists zz_ticket on pii.parent_request;
create trigger zz_ticket after insert or update of answered_at on pii.parent_request
  for each row execute function internal.ticket_from_request();

-- ------------------------------------------------------------------ the website's doors

-- May the signed-in member of staff see this ticket: the class's educators and the desk readers, with the `tickets`
-- right. A ticket of no class (the office's) only a reader sees.
create or replace function internal.ticket_seen(p_ticket uuid) returns boolean
language sql stable security definer set search_path = public, pii, pg_temp as $$
  select exists (
    select 1
    from ticket t
    join pii.my_ticket_classes() m on true
    where t.id = p_ticket and t.tenant_id = public.my_tenant() and 'tickets' = any (public.my_rights())
      and (m.all_classes or t.class_label in (
        select internal.class_label(sc.grade_code, sc.section) from school_class sc where sc.id = any (m.class_ids)))
  )
$$;

-- The tickets the signed-in member of staff may see: every open one, and those resolved in the last 30 days.
-- `p_state` 'open' or 'resolved' narrows it; null gives both. Most overdue first, then oldest.
create or replace function public.my_tickets(p_state text default null)
returns table (id uuid, source text, conversation bigint, request_id uuid, class_label text, type_code text,
               type_label text, level integer, level_label text, owner_role text, state text, opened_at timestamptz,
               reply_due timestamptz, replied_at timestamptz, resolved_at timestamptz, late boolean)
language sql stable security definer set search_path = public, pii, pg_temp as $$
  select t.id, t.source, t.conversation, t.request_id, t.class_label, t.type_code, ty.label, t.level, l.label,
         l.owner_role, t.state, t.opened_at, t.reply_due, t.replied_at, t.resolved_at,
         (t.state = 'open' and t.replied_at is null and t.reply_due is not null and t.reply_due <= now())
  from ticket t
  join pii.my_ticket_classes() m on true
  join ticket_level l on l.tenant_id = t.tenant_id and l.level = t.level
  left join ticket_type ty on ty.tenant_id = t.tenant_id and ty.code = t.type_code
  where t.tenant_id = public.my_tenant() and 'tickets' = any (public.my_rights())
    and (p_state is null or t.state = p_state)
    and (t.state = 'open' or t.resolved_at > now() - interval '30 days')
    and (m.all_classes or t.class_label in (
      select internal.class_label(sc.grade_code, sc.section) from school_class sc where sc.id = any (m.class_ids)))
  order by (t.state = 'open') desc, t.reply_due nulls last, t.opened_at, t.id
$$;

-- One ticket's story, oldest first; nothing for a ticket the caller may not see.
create or replace function public.ticket_story(p_ticket uuid)
returns table (kind text, actor text, note text, step integer, sent_to integer, at timestamptz)
language sql stable security definer set search_path = public, pii, pg_temp as $$
  select e.kind, e.actor, e.note, e.step, e.sent_to, e.at
  from ticket_event e
  where e.ticket_id = p_ticket and internal.ticket_seen(p_ticket)
  order by e.at, e.created_at, e.id
$$;

-- Sorts a ticket into a type. The type's level is taken only if higher (a level never drops by itself). → the level after.
create or replace function public.ticket_set_type(p_ticket uuid, p_type text, p_actor text) returns integer
language plpgsql security definer set search_path = public, pii, pg_temp as $$
declare
  t ticket; v_type ticket_type;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'say who is sorting this ticket';
  end if;
  if not internal.ticket_seen(p_ticket) then
    raise exception 'this ticket is not one you may change' using errcode = '42501';
  end if;
  select * into t from ticket x where x.id = p_ticket for update;
  if t.state <> 'open' then
    raise exception 'this ticket is closed';
  end if;
  select * into v_type from ticket_type y where y.tenant_id = t.tenant_id and y.code = p_type and y.active;
  if v_type.code is null then
    raise exception 'that is not a type of ticket';
  end if;
  if t.type_code is not distinct from v_type.code then
    return t.level;
  end if;
  update ticket set type_code = v_type.code, updated_at = now() where id = t.id;
  insert into ticket_event (tenant_id, ticket_id, kind, actor, note) values (t.tenant_id, t.id, 'typed', btrim(p_actor), v_type.code);
  if v_type.level > t.level then
    update ticket set level = v_type.level, reply_due = case when replied_at is null then null else reply_due end,
                      updated_at = now() where id = t.id;
    insert into ticket_event (tenant_id, ticket_id, kind, actor, note)
    values (t.tenant_id, t.id, 'level_up', btrim(p_actor), 'type ' || v_type.code);
    return v_type.level;
  end if;
  return t.level;
end $$;

-- Raises or lowers a ticket's level. Lowering needs a reason. The deadline is priced again by the engine's next tick.
-- → the level after.
create or replace function public.ticket_set_level(p_ticket uuid, p_level integer, p_actor text, p_note text)
returns integer
language plpgsql security definer set search_path = public, pii, pg_temp as $$
declare
  t ticket;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'say who is changing this ticket';
  end if;
  if p_level is null or p_level not between 1 and 4 then
    raise exception 'a level is 1 to 4';
  end if;
  if not internal.ticket_seen(p_ticket) then
    raise exception 'this ticket is not one you may change' using errcode = '42501';
  end if;
  select * into t from ticket x where x.id = p_ticket for update;
  if t.state <> 'open' then
    raise exception 'this ticket is closed';
  end if;
  if p_level = t.level then
    return t.level;
  end if;
  if p_level < t.level and btrim(coalesce(p_note, '')) = '' then
    raise exception 'say why the level goes down';
  end if;
  update ticket set level = p_level, reply_due = case when replied_at is null then null else reply_due end,
                    updated_at = now() where id = t.id;
  insert into ticket_event (tenant_id, ticket_id, kind, actor, note)
  values (t.tenant_id, t.id, case when p_level > t.level then 'level_up' else 'level_down' end, btrim(p_actor),
          nullif(btrim(coalesce(p_note, '')), ''));
  return p_level;
end $$;

-- ------------------------------------------------------------------ the engine's door to staff emails

-- The emails of the staff who hold any of these roles today, for the escalation tick. Each read is logged, as
-- `pii.read_staff` does. The engine has no grant on `pii.staff`: this is its one door for the alert.
create or replace function pii.ticket_alert_emails(p_tenant uuid, p_roles text[]) returns table (email text)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  if p_roles is null or cardinality(p_roles) = 0 then
    return;
  end if;
  return query
  with held as (
    select distinct g.staff_id
    from public.staff_role_grant g
    join public.staff s on s.id = g.staff_id and s.tenant_id = p_tenant and s.active
    where g.tenant_id = p_tenant and g.role_code = any (p_roles)
      and g.valid_from <= internal.school_day(p_tenant, now())
      and (g.valid_to is null or g.valid_to > internal.school_day(p_tenant, now()))
  ), logged as (
    insert into public.access_log (tenant_id, actor, action)
    select p_tenant, 'ticket alert', 'read_pii_staff' from held
  )
  select ps.email from held h join pii.staff ps on ps.staff_id = h.staff_id and ps.tenant_id = p_tenant
  order by ps.email;
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.class_label(text, text), internal.ticket_seed(uuid), internal.ticket_seed_on_new_school(),
  internal.ticket_from_request(), internal.ticket_seen(uuid), public.my_tickets(text), public.ticket_story(uuid),
  public.ticket_set_type(uuid, text, text), public.ticket_set_level(uuid, integer, text, text),
  pii.ticket_alert_emails(uuid, text[]) from public;
revoke all on ticket, ticket_event, ticket_level, ticket_type from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the school edits its levels and types in Setup; a ticket itself is read and changed only through the doors
    grant select, insert, update on ticket_level, ticket_type to app_web;
    grant execute on function public.my_tickets(text), public.ticket_story(uuid),
      public.ticket_set_type(uuid, text, text), public.ticket_set_level(uuid, integer, text, text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on ticket_level, ticket_type to app_engine;
    grant select, insert, update on ticket to app_engine;
    grant select, insert on ticket_event to app_engine;
    revoke delete, truncate on ticket from app_engine;  -- a ticket is resolved, never deleted: the history is kept
    grant execute on function pii.ticket_alert_emails(uuid, text[]) to app_engine;
  end if;
  -- Supabase's own roles are given every new table by default: neither reads a ticket
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on ticket, ticket_event, ticket_level, ticket_type from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on ticket, ticket_event, ticket_level, ticket_type from authenticated;
  end if;
end $$;

-- A ticket holds a chat's number or a request's id, a class label and times: no name, no phone, no words. The website
-- reaches it only through the doors above, which keep to the caller's classes.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'ticket', null, null, null, 'school_wide', 'a parent message''s chat number or request id, class label, level and times: no name, no phone, no words; a page reads it through my_tickets and the doors, which keep to the caller''s classes, and cannot write it'),
  ('public', 'ticket_event', null, null, null, 'school_wide', 'a ticket''s story (kind, who by name as signed, a reason, the time): no parent, no child, no message words; a page reads it through ticket_story, which keeps to the caller''s classes'),
  ('public', 'ticket_level', null, null, null, 'school_wide', 'the school''s rule: how long each level may wait and who is told'),
  ('public', 'ticket_type', null, null, null, 'school_wide', 'the school''s rule: the kinds of parent message and their starting level')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
