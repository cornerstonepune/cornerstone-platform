-- School-OS slice F3, the parent desk made WhatsApp first (ADR 0147; supersedes ADR 0145 items 1, 6, 7).
--
--   * `parent_wa_link`: a one-time sign-in link sent to a parent in WhatsApp, tied to the phone it was sent to (the
--     token's sha-256 only; 10 minutes; used once). Opening it checks the phone still gives this one parent.
--   * `parent_request_chat`: which Chatwoot conversation a request was posted into (the tickets live in Chatwoot).
--   * Who sees a parent's ticket: whoever sees the child (ADR 0147 item 5): the 'everything' reach of `children`
--     (coordinator, principal, office) and the 'own' reach (the educator of the child's class today). A ticket with no
--     child is seen only by the 'everything' reach.
--   * `pii.my_ticket_parents(actor)`: for the signed-in member of staff, the parents whose tickets they may see, with
--     the phone (to find their Chatwoot chats) and the child; each child row read is logged (`read_ticket_parents`).
--   * `pii.parent_class(parent)`: the classes of a parent's active children today, for routing a new chat. No names.
--   * `pii.my_ticket_classes()`: the classes whose chats the signed-in member of staff may see on the desk. A chat is
--     shown by its class label, never by the parent's phone: one parent's phone can carry a sibling's chat in another
--     class, or a grievance about no child. `all_classes` is true for the 'everything' reach.
--   * `pii.requests_to_relay(tenant, since)`: for the engine's relay, the requests sent from a parent's page that are
--     not yet in a chat, with the parent's phone, the child's first name and the child's class today. The engine has
--     no grant on `pii.child` (names go only through logged functions), so this is its one door; each child named is
--     logged (`relay_request`, actor 'desk relay').
--
-- ADDITIVE ONLY: two new tables, functions and access rows. PR 1068's tables, the grievance readers and the office's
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

-- May the signed-in member of staff see a ticket about this child? Whoever sees the child sees its tickets.
create or replace function pii.may_see_ticket(p_child uuid) returns boolean
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select public.my_reach('children') = 'all'
      or (p_child is not null and public.my_reach('children') = 'own'
          and p_child = any (public.my_ids('children', 'child')))
$$;

-- The parents whose tickets the signed-in member of staff may see, one row per parent and child, with the parent's
-- phone (to find their Chatwoot chats). Each row is logged under `p_actor`, the page's signed-in email.
create or replace function pii.my_ticket_parents(p_actor text)
returns table (parent_id uuid, phone text, parent_first_name text, child_id uuid, child_first_name text,
               child_last_name text, class_id uuid)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'who is asking' using errcode = '42501';
  end if;
  return query
  with seen as (
    select p.id as parent_id, p.tenant_id, fc.child_id, e.class_id
    from public.parent p
    join public.family_child fc on fc.family_id = p.family_id
    join public.child c on c.id = fc.child_id and c.active
    left join public.enrolment e on e.child_id = fc.child_id and e.to_date is null
    where p.tenant_id = public.my_tenant() and pii.may_see_ticket(fc.child_id)
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select distinct s.tenant_id, p_actor, s.child_id, 'read_ticket_parents' from seen s
  )
  select s.parent_id, pp.phone, pp.first_name, s.child_id, pc.first_name, pc.last_name, s.class_id
  from seen s
  join pii.parent pp on pp.parent_id = s.parent_id
  join pii.child pc on pc.child_id = s.child_id
  where pp.phone is not null
  order by pc.first_name, s.child_id, pp.first_name;
end $$;

-- The classes of a parent's active children today, for routing a new chat to the right people. Ids only.
create or replace function pii.parent_class(p_parent uuid) returns table (child_id uuid, class_id uuid)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select fc.child_id, e.class_id
  from public.parent p
  join public.family_child fc on fc.family_id = p.family_id
  join public.child c on c.id = fc.child_id and c.active
  left join public.enrolment e on e.child_id = fc.child_id and e.to_date is null
  where p.id = p_parent
  order by fc.child_id
$$;

-- The classes whose chats the signed-in member of staff may see on the desk (a chat is shown by its class label, set by
-- the router). → one row: all_classes (the 'everything' reach of `children`), and the own classes for the 'own' reach.
create or replace function pii.my_ticket_classes() returns table (all_classes boolean, class_ids uuid[])
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select public.my_reach('children') = 'all',
         case when public.my_reach('children') = 'own' then public.my_ids('children', 'class') else '{}'::uuid[] end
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
  left join public.enrolment e on e.child_id = t.child_id and e.to_date is null
  left join public.school_class sc on sc.id = e.class_id
  order by t.created_at, t.id;
end $$;

revoke all on function pii.may_see_ticket(uuid), pii.my_ticket_parents(text), pii.parent_class(uuid),
  pii.my_ticket_classes(), pii.requests_to_relay(uuid, timestamptz) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select, update on parent_wa_link to app_web;
    grant select, insert on parent_request_chat to app_web;
    grant execute on function pii.parent_by_phone(uuid, text), pii.my_ticket_parents(text), pii.my_ticket_classes()
      to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert on parent_wa_link to app_engine;
    grant select, insert on parent_request_chat to app_engine;
    grant execute on function pii.parent_class(uuid), pii.requests_to_relay(uuid, timestamptz) to app_engine;
  end if;
end $$;

-- The link is read before anyone is known, as `parent_link`. A request's chat number holds no name: school-wide.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'parent_wa_link', null, null, null, 'school_wide', 'sign-in before anyone is known: the website reads these as the parent''s login itself, so they stay open to it'),
  ('public', 'parent_request_chat', null, null, null, 'school_wide', 'a request''s Chatwoot conversation number: no name, no words')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
