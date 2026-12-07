-- School-OS slice F3, the parent's page and what parents send (M10; docs/loop/notes/school-os.md §4; ADR 0145).
--
--   * A parent signs in with the email the school holds for them (`pii.parent.email`): the site emails a one-time link
--     (`parent_link`, the token's hash only, as `password_link`); the link opens a parent session bound to that one
--     parent, and so to their one family (`parent.family_id`). No new database role: the site stays `app_web`.
--   * `pii.parent_request`: what a parent sends — an absence (a child, two dates, a reason), a concern or a grievance —
--     and the office's answer. In `pii` because a parent's words may hold names. Nobody reads or writes it directly:
--     every door is a function below, and each one that shows names or words writes `access_log`.
--   * The parent's doors take the parent's id and work out the family from it, so no argument can reach another family.
--   * The office's doors read who is asking from the sign-in (`app.staff_id`, as every policy does), never from an
--     argument: the 'everything' group sees absences and concerns; a grievance only the roles named for it in
--     `parent_request_reader` (seeded: head, founder, coordinator, deputy coordinator). A kind with no reader row is seen
--     by nobody: the rule fails closed. An educator sees nothing.
--
-- ADDITIVE ONLY: three new tables, their seeded rows, functions and access rows. No existing table is altered and no
-- existing row changed. Written to run twice.

create table if not exists parent_link (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  parent_id  uuid not null references parent(id) on delete cascade,
  email      text not null,                              -- the address it was sent to; opening it checks it is still this parent's
  token_hash text not null unique,                       -- sha-256 of the emailed token, never the token
  expires_at timestamptz not null,
  used_at    timestamptz,
  mail       text check (mail in ('sent', 'not configured', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists parent_link_parent_idx on parent_link (parent_id);

create table if not exists pii.parent_request (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenant(id) on delete cascade,
  family_id    uuid not null references public.family(id),
  parent_id    uuid not null references public.parent(id),
  child_id     uuid references public.child(id),
  kind         text not null check (kind in ('absence', 'concern', 'grievance')),
  body         text not null check (btrim(body) <> '' and length(body) <= 2000),
  absent_from  date,
  absent_to    date,
  channel      text not null check (channel in ('page', 'outside')),  -- 'outside': the WhatsApp desk, later
  answer       text check (answer is null or btrim(answer) <> ''),
  answered_by  text,
  answered_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- an absence names a child and two dates in order; nothing else carries dates
  check (kind <> 'absence' or (child_id is not null and absent_from is not null and absent_to is not null
                               and absent_from <= absent_to)),
  check (kind = 'absence' or (absent_from is null and absent_to is null)),
  -- answered means all three, or none
  check ((answered_at is null) = (answer is null) and (answered_at is null) = (answered_by is null))
);
create index if not exists parent_request_open_idx on pii.parent_request (tenant_id, created_at) where answered_at is null;
create index if not exists parent_request_parent_idx on pii.parent_request (parent_id);

create table if not exists parent_request_reader (
  tenant_id  uuid not null references tenant(id) on delete cascade,
  kind       text not null check (kind in ('absence', 'concern', 'grievance')),
  role_code  text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, kind, role_code),
  foreign key (tenant_id, role_code) references role (tenant_id, code) on delete cascade
);

create or replace function internal.parent_desk_readers(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into parent_request_reader (tenant_id, kind, role_code)
  select p_tenant, 'grievance', r.code from role r
  where r.tenant_id = p_tenant and r.code in ('head', 'founder', 'coordinator', 'deputy_coordinator')
  on conflict do nothing;
end $$;

create or replace function internal.parent_desk_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.parent_desk_readers(new.id);
  return new;
end $$;

-- after the roles are made (same-event triggers fire in name order)
drop trigger if exists zz_parent_desk on tenant;
create trigger zz_parent_desk after insert on tenant for each row execute function internal.parent_desk_on_new_school();

select internal.parent_desk_readers(id) from tenant;

-- ---- The parent's doors. Each takes the signed-in parent's id; the family is the parent's own, never an argument.

-- The one parent whose email this is (spaces and case aside), or null when nobody's or more than one parent's: a shared
-- email signs nobody in rather than guess which parent it is.
create or replace function pii.parent_by_email(p_tenant uuid, p_email text) returns uuid
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select case when count(*) = 1 then min(pp.parent_id::text)::uuid end
  from pii.parent pp
  where pp.tenant_id = p_tenant and pp.email = lower(btrim(coalesce(p_email, ''))) and pp.email is not null
$$;

-- The one parent whose ten-digit number this is, or null. For the outside route (the engine), not the site.
create or replace function pii.parent_by_phone(p_tenant uuid, p_phone text) returns uuid
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select pp.parent_id from pii.parent pp where pp.tenant_id = p_tenant and pp.phone = p_phone
$$;

-- The parent's own family's active children, with their names; each name read is logged against the parent.
create or replace function pii.parent_children(p_parent uuid)
returns table (child_id uuid, first_name text, last_name text)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with mine as (
    select fc.child_id, fc.tenant_id from public.parent p
    join public.family_child fc on fc.family_id = p.family_id
    join public.child c on c.id = fc.child_id and c.active
    where p.id = p_parent
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select m.tenant_id, 'parent ' || p_parent, m.child_id, 'parent_read_child' from mine m
  )
  select m.child_id, pc.first_name, pc.last_name
  from mine m join pii.child pc on pc.child_id = m.child_id
  order by pc.first_name, m.child_id;
end $$;

-- The parent's own family's fee account: what is owed, what is paid and the balance (fee_account's sums, ADR 0144);
-- what is due now (charges due by the school's today, less every payment, never below nought); and the next due date
-- with the charges due on it.
create or replace function pii.parent_account(p_parent uuid)
returns table (owed numeric, paid numeric, balance numeric, due_now numeric, next_due date, next_amount numeric)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p where p.id = p_parent
  )
  select a.owed, a.paid, a.balance,
         greatest(coalesce((select sum(c.amount) from public.fee_charge c
                            where c.family_id = me.family_id and c.due_on <= me.today), 0) - a.paid, 0)::numeric(12, 2),
         n.due_on, n.amount
  from me
  join public.fee_account a on a.family_id = me.family_id
  left join lateral (
    select c.due_on, sum(c.amount)::numeric(12, 2) as amount from public.fee_charge c
    where c.family_id = me.family_id and c.due_on > me.today
    group by c.due_on order by c.due_on limit 1
  ) n on true
$$;

-- What this parent sent, newest first, with the office's answer. Only their own: the other parent of the family does
-- not see it (a grievance may be about home).
create or replace function pii.parent_requests(p_parent uuid)
returns table (id uuid, kind text, child_id uuid, child_first_name text, body text, absent_from date, absent_to date,
               created_at timestamptz, answer text, answered_at timestamptz)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select r.id, r.kind, r.child_id, pc.first_name, r.body, r.absent_from, r.absent_to, r.created_at, r.answer, r.answered_at
  from pii.parent_request r left join pii.child pc on pc.child_id = r.child_id
  where r.parent_id = p_parent
  order by r.created_at desc, r.id
$$;

-- Files one request for this parent, from the page or from outside. The child, when named, must be an active child of
-- the parent's own family; the table's checks hold the rest (an absence's child and dates). → the new request's id.
create or replace function pii.file_parent_request(p_parent uuid, p_child uuid, p_kind text, p_body text,
                                                   p_from date, p_to date, p_channel text) returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare
  fam public.family%rowtype;
  made uuid;
begin
  select f.* into fam from public.parent p join public.family f on f.id = p.family_id where p.id = p_parent;
  if fam.id is null then
    raise exception 'not a parent' using errcode = '42501';
  end if;
  if p_child is not null and not exists (
    select 1 from public.family_child fc join public.child c on c.id = fc.child_id and c.active
    where fc.family_id = fam.id and fc.child_id = p_child
  ) then
    raise exception 'not a child of this family' using errcode = '42501';
  end if;
  insert into pii.parent_request (tenant_id, family_id, parent_id, child_id, kind, body, absent_from, absent_to, channel)
  values (fam.tenant_id, fam.id, p_parent, p_child, p_kind, btrim(coalesce(p_body, '')), p_from, p_to, p_channel)
  returning pii.parent_request.id into made;
  return made;
end $$;

-- ---- The office's doors. Who is asking comes from the sign-in (app.staff_id), as every policy does.

-- May the signed-in member of staff see requests of this kind? The office ('everything' reach of staff) sees absences
-- and concerns; a kind with reader rows only those roles, held today. Fails closed: a grievance with no reader is no one's.
create or replace function pii.may_read_request(p_kind text) returns boolean
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select public.my_reach('staff') = 'all' and (
    (p_kind <> 'grievance' and not exists (
       select 1 from public.parent_request_reader r where r.tenant_id = public.my_tenant() and r.kind = p_kind))
    or exists (
       select 1 from internal.resolve_staff() me
       cross join lateral (select internal.school_day(me.tenant_id, now()) as d) today
       join public.staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
         and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)
       join public.parent_request_reader r on r.tenant_id = g.tenant_id and r.role_code = g.role_code and r.kind = p_kind))
$$;

-- Every request the signed-in member of staff may see, unanswered first and oldest first, with who sent it and about
-- which child. Each row shown is logged (`read_request`) under `p_actor`, the page's signed-in email.
create or replace function pii.office_requests(p_actor text)
returns table (id uuid, kind text, family_id uuid, child_id uuid, child_first_name text, child_last_name text,
               parent_first_name text, parent_last_name text, relation text, body text, absent_from date,
               absent_to date, channel text, created_at timestamptz, answer text, answered_by text, answered_at timestamptz)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with seen as (
    select r.* from pii.parent_request r
    where r.tenant_id = public.my_tenant() and pii.may_read_request(r.kind)
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select s.tenant_id, p_actor, s.child_id, 'read_request' from seen s
  )
  select s.id, s.kind, s.family_id, s.child_id, pc.first_name, pc.last_name, pp.first_name, pp.last_name, p.relation,
         s.body, s.absent_from, s.absent_to, s.channel, s.created_at, s.answer, s.answered_by, s.answered_at
  from seen s
  join public.parent p on p.id = s.parent_id
  join pii.parent pp on pp.parent_id = s.parent_id
  left join pii.child pc on pc.child_id = s.child_id
  order by (s.answered_at is not null), s.created_at, s.id;
end $$;

-- Answers and closes one request the signed-in member of staff may see. An answer is given once: a request already
-- answered, or one this person may not see, is left as it is. → true when this call answered it.
create or replace function pii.answer_parent_request(p_request uuid, p_answer text, p_actor text) returns boolean
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare
  n integer;
begin
  update pii.parent_request r
  set answer = btrim(p_answer), answered_by = p_actor, answered_at = now(), updated_at = now()
  where r.id = p_request and r.answered_at is null and r.tenant_id = public.my_tenant()
    and pii.may_read_request(r.kind) and btrim(coalesce(p_answer, '')) <> '' and btrim(coalesce(p_actor, '')) <> '';
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.access_log (tenant_id, actor, child_id, action)
    select r.tenant_id, p_actor, r.child_id, 'answer_request' from pii.parent_request r where r.id = p_request;
  end if;
  return n = 1;
end $$;

revoke all on function pii.parent_by_email(uuid, text), pii.parent_by_phone(uuid, text), pii.parent_children(uuid),
  pii.parent_account(uuid), pii.parent_requests(uuid), pii.file_parent_request(uuid, uuid, text, text, date, date, text),
  pii.may_read_request(text), pii.office_requests(text), pii.answer_parent_request(uuid, text, text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select, insert, update on parent_link to app_web;
    grant select on parent_request_reader to app_web;
    grant execute on function pii.parent_by_email(uuid, text), pii.parent_children(uuid), pii.parent_account(uuid),
      pii.parent_requests(uuid), pii.file_parent_request(uuid, uuid, text, text, date, date, text),
      pii.office_requests(text), pii.answer_parent_request(uuid, text, text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on parent_link, parent_request_reader, pii.parent_request to app_engine;
    grant execute on function pii.parent_by_phone(uuid, text), pii.parent_children(uuid), pii.parent_account(uuid),
      pii.parent_requests(uuid), pii.file_parent_request(uuid, uuid, text, text, date, date, text) to app_engine;
  end if;
end $$;

-- `parent_link` is read before anyone is known, as `password_link`. The requests are the kind `staff`, reached by the
-- 'everything' group only through policies, and by everyone only through the doors above: the site has no grant on
-- the table itself. The readers are the school's published rule.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'parent_link', null, null, null, 'school_wide', 'sign-in before anyone is known: the website reads and writes these as the parent''s login itself, so they stay open to it'),
  ('pii', 'parent_request', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'parent_request_reader', null, null, null, 'school_wide', 'which roles see a grievance: the school''s rule')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
