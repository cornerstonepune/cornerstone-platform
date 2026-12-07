-- School-OS slice F3, the parent desk made WhatsApp first (ADR 0147; supersedes ADR 0145 items 1, 6, 7).
--
--   * `parent_wa_link`: a one-time sign-in link sent to a parent in WhatsApp, tied to the phone it was sent to (the
--     token's sha-256 only; 10 minutes; used once). Opening it checks the phone still gives this one parent.
--   * `parent_request_chat`: which Chatwoot conversation a request was posted into (the tickets live in Chatwoot).
--   * Who sees a parent's ticket (ADR 0147 items 5, 10 and 17): the roles listed in `desk_reader` (seeded: coordinator
--     and head, Nimish 7 Dec: "Coordinator and principal only"), held today, see every class's chats; everyone else
--     sees the chats labelled with a class they teach today. Nobody on the website is given a parent's phone.
--   * `pii.parent_class(parent)`: the classes of a parent's active children today, for routing a new chat. No names.
--   * `pii.my_ticket_classes()`: the classes whose chats the signed-in member of staff may see on the desk. A chat is
--     shown by its class label, never by the parent's phone: one parent's phone can carry a sibling's chat in another
--     class, or a grievance about no child. `all_classes` is true for a reader (`desk_reader`), and only for one.
--   * `pii.requests_to_relay(tenant, since)`: for the engine's relay, the requests sent from a parent's page that are
--     not yet in a chat, with the parent's phone, the child's first name and the child's class today. The engine has
--     no grant on `pii.child` (names go only through logged functions), so this is its one door; each child named is
--     logged (`relay_request`, actor 'desk relay').
--
-- ADDITIVE ONLY: three new tables, their seeded rows, functions and access rows. PR 1068's tables, the grievance readers and the office's
-- doors stay as they are and are no longer used by any screen (ADR 0147). Written to run twice.

create table if not exists parent_wa_link (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  parent_id  uuid not null references parent(id) on delete cascade,
  phone      text not null check (phone ~ '^[0-9]{10}$'),  -- the number it was sent to
  token_hash text not null unique,                         -- sha-256 of the token, never the token
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at <= created_at + interval '10 minutes')
);
create index if not exists parent_wa_link_parent_idx on parent_wa_link (parent_id);

create table if not exists parent_request_chat (
  request_id   uuid primary key references pii.parent_request(id) on delete cascade,
  tenant_id    uuid not null references tenant(id) on delete cascade,
  conversation bigint not null check (conversation > 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- The roles that see every class's desk chats, grievances included (ADR 0147 item 17). The school's rule, so rows, not
-- code: seeded with the coordinator and the head (the principal). A co-founder or a deputy coordinator is one row away.
create table if not exists desk_reader (
  tenant_id  uuid not null references tenant(id) on delete cascade,
  role_code  text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, role_code),
  foreign key (tenant_id, role_code) references role (tenant_id, code) on delete cascade
);

create or replace function internal.desk_readers(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into desk_reader (tenant_id, role_code)
  select p_tenant, r.code from role r
  where r.tenant_id = p_tenant and r.code in ('coordinator', 'head')
  on conflict do nothing;
end $$;

create or replace function internal.desk_readers_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.desk_readers(new.id);
  return new;
end $$;

-- after the roles are made (same-event triggers fire in name order)
drop trigger if exists zz_parent_desk_readers on tenant;
create trigger zz_parent_desk_readers after insert on tenant for each row
  execute function internal.desk_readers_on_new_school();

select internal.desk_readers(id) from tenant;

-- The classes of a parent's active children today (the school's day, as `my_ids` reads a class), for routing a new chat
-- to the right people. Ids only.
create or replace function pii.parent_class(p_parent uuid) returns table (child_id uuid, class_id uuid)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select fc.child_id, e.class_id
  from public.parent p
  join public.family_child fc on fc.family_id = p.family_id
  join public.child c on c.id = fc.child_id and c.active
  left join public.enrolment e on e.child_id = fc.child_id
    and e.from_date <= internal.school_day(p.tenant_id, now())
    and (e.to_date is null or e.to_date > internal.school_day(p.tenant_id, now()))
  where p.id = p_parent
  order by fc.child_id
$$;

-- The classes whose chats the signed-in member of staff may see on the desk (a chat is shown by its class label, set by
-- the router). → one row: all_classes, true for a reader (a role in `desk_reader`, held today), and for anyone else the
-- classes they teach today (`my_ids('children', 'class')`), whatever else their role may read.
create or replace function pii.my_ticket_classes() returns table (all_classes boolean, class_ids uuid[])
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with reader as (
    select exists (
      select 1 from internal.resolve_staff() me
      cross join lateral (select internal.school_day(me.tenant_id, now()) as d) today
      join public.staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
        and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)
      join public.desk_reader r on r.tenant_id = g.tenant_id and r.role_code = g.role_code
    ) as yes
  )
  select reader.yes, case when reader.yes then '{}'::uuid[] else public.my_ids('children', 'class') end from reader
$$;

-- The requests sent from a parent's page since `p_since` that no chat holds yet, oldest first, for the engine's relay:
-- the words, the parent's phone, the child's first name and the grade and section of the child's class today (null
-- when the request names no child, or the child is in no class). Each child named is logged.
create or replace function pii.requests_to_relay(p_tenant uuid, p_since timestamptz)
returns table (id uuid, kind text, body text, absent_from date, absent_to date, phone text, child_first_name text,
               grade_code text, section text)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with todo as (
    select r.* from pii.parent_request r
    where r.tenant_id = p_tenant and r.channel = 'page' and r.created_at >= p_since
      and not exists (select 1 from public.parent_request_chat x where x.request_id = r.id)
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select t.tenant_id, 'desk relay', t.child_id, 'relay_request' from todo t where t.child_id is not null
  )
  select t.id, t.kind, t.body, t.absent_from, t.absent_to, pp.phone, pc.first_name, sc.grade_code, sc.section
  from todo t
  join pii.parent pp on pp.parent_id = t.parent_id
  left join pii.child pc on pc.child_id = t.child_id
  left join public.enrolment e on e.child_id = t.child_id
    and e.from_date <= internal.school_day(p_tenant, now())
    and (e.to_date is null or e.to_date > internal.school_day(p_tenant, now()))
  left join public.school_class sc on sc.id = e.class_id
  order by t.created_at, t.id;
end $$;

revoke all on function pii.parent_class(uuid), pii.my_ticket_classes(), pii.requests_to_relay(uuid, timestamptz)
  from public;
revoke all on parent_wa_link, parent_request_chat, desk_reader from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the website marks a link used and changes nothing else of it (as `password_link`): never whose it is
    grant select on parent_wa_link to app_web;
    grant update (used_at) on parent_wa_link to app_web;
    grant select, insert on parent_request_chat to app_web;
    grant select on desk_reader to app_web;
    grant execute on function pii.parent_by_phone(uuid, text), pii.my_ticket_classes() to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert on parent_wa_link to app_engine;
    grant select, insert on parent_request_chat to app_engine;
    grant select on desk_reader to app_engine;
    grant execute on function pii.parent_class(uuid), pii.requests_to_relay(uuid, timestamptz) to app_engine;
  end if;
  -- Supabase's own roles are given every new table by default: neither reads a sign-in link or a chat number
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on parent_wa_link, parent_request_chat, desk_reader from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on parent_wa_link, parent_request_chat, desk_reader from authenticated;
  end if;
end $$;

-- The link is read before anyone is known, as `parent_link`. A request's chat number holds no name: school-wide.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'parent_wa_link', null, null, null, 'school_wide', 'sign-in before anyone is known: the website reads these as the parent''s login itself, so they stay open to it'),
  ('public', 'parent_request_chat', null, null, null, 'school_wide', 'a request''s Chatwoot conversation number: no name, no words'),
  ('public', 'desk_reader', null, null, null, 'school_wide', 'which roles see every class''s desk chats: the school''s rule')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
