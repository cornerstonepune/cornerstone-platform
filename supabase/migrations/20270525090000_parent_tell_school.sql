-- Tell the school: a parent's form is sorted by the parent in two taps, and carries a voice note, photos or files
-- (ADR 0273; Nimish, 21 Dec 2026: "a nice drop down where a parent can choose the nature of an issue ... one or two
-- choices so that the ticket gets auto tagged ... a voice note or even put an attachment ... we have so much data now
-- on tickets; where did you even use that?").
--
--   * `pii.parent_request.type_code`: the ticket type the parent picked (ADR 0263's types from 5,446 old parent notes).
--     The ticket opened by the form takes that type, its level, owner, who sees it and who is told: the same routing a
--     WhatsApp message gets from its words. `kind` stays (absence / concern / grievance) and is worked out from the type,
--     so who may read a request (`pii.may_read_request`) and the relay are unchanged.
--   * `pii.parent_request_file`: a voice note, photo or file sent with a request, at most 4 a request and 4 MB in all
--     (the site's upload cap). In `pii`: a photo or a voice may show or name a child. Never changed, never read
--     directly by the site: the parent's door writes it, the staff's doors read it only for a ticket the caller may see.
--   * `pii.file_parent_request_typed`: the parent's one door for the new form (the old door stays for old callers).
--     A request with no words but a voice note or a file keeps a placeholder line ("(a voice note)") so every reader
--     of `body` still has words to show.
--   * Staff doors keyed by the ticket, so a class's educators (who see the ticket, ADR 0263 `class_sees`) can read and
--     answer it, where `pii.office_requests` lets only the office; a grievance stays its readers' only (`pii.may_read_request`): `pii.ticket_form`, `pii.ticket_form_file`,
--     `pii.ticket_form_answer`. Each read of a named child is logged.
--
-- ADDITIVE: one column, one table, six functions, one trigger function redefined. Written to run twice.

alter table pii.parent_request add column if not exists type_code text;
do $$ begin
  alter table pii.parent_request add constraint parent_request_type_fkey
    foreign key (tenant_id, type_code) references public.ticket_type (tenant_id, code);
exception when duplicate_object then null;
end $$;

create table if not exists pii.parent_request_file (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenant(id) on delete cascade,
  request_id  uuid not null references pii.parent_request(id) on delete cascade,
  kind        text not null check (kind in ('voice', 'photo', 'file')),
  name        text not null check (btrim(name) <> '' and length(name) <= 120),
  mime        text not null check (mime in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac',
                                            'image/jpeg', 'image/png', 'image/webp', 'image/heic',
                                            'application/pdf')),
  body        bytea not null check (octet_length(body) between 1 and 4194304),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists parent_request_file_request_idx on pii.parent_request_file (request_id);
comment on table pii.parent_request_file is 'A voice note, photo or file a parent sent with a request (ADR 0273). Read only through pii.ticket_form_file for a ticket the caller may see.';

create or replace function internal.parent_request_file_kept() returns trigger
language plpgsql set search_path = pii, public, pg_temp as $$
begin
  raise exception 'what a parent sent is never changed';
end $$;
drop trigger if exists parent_request_file_kept on pii.parent_request_file;
create trigger parent_request_file_kept before update on pii.parent_request_file
  for each row execute function internal.parent_request_file_kept();

-- The parent's door: files one request of the type they picked, with its files, for a child of their own family (or
-- none). `p_files` is a JSON array of {kind, name, mime, data} where data is base64. → the new request's id.
-- Refusals: 42501 not a parent / not a child of this family; 23514 an unknown type, no words and no file, more than 4
-- files or more than 4 MB in all (the table's checks hold the rest).
create or replace function pii.file_parent_request_typed(p_parent uuid, p_child uuid, p_type text, p_body text,
                                                         p_from date, p_to date, p_files jsonb) returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare
  fam public.family%rowtype;
  v_kind text;
  v_body text := btrim(coalesce(p_body, ''));
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
  v_total bigint;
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
  if p_type in ('concern', 'admissions') or not exists (
    select 1 from public.ticket_type t where t.tenant_id = fam.tenant_id and t.code = p_type and t.active
  ) then
    raise exception 'not a kind of message this school takes' using errcode = '23514';
  end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 4 then
    raise exception 'at most four files' using errcode = '23514';
  end if;
  select coalesce(sum(octet_length(decode(f ->> 'data', 'base64'))), 0) into v_total from jsonb_array_elements(v_files) f;
  if v_total > 4194304 then
    raise exception 'the files are more than 4 MB' using errcode = '23514';
  end if;
  if v_body = '' then
    if jsonb_array_length(v_files) = 0 then
      raise exception 'no words and no file' using errcode = '23514';
    end if;
    v_body := case when exists (select 1 from jsonb_array_elements(v_files) f where f ->> 'kind' = 'voice')
                   then '(a voice note)' else '(a photo or file)' end;
  end if;
  v_kind := case p_type when 'absence' then 'absence' when 'grievance' then 'grievance' else 'concern' end;

  insert into pii.parent_request (tenant_id, family_id, parent_id, child_id, kind, type_code, body, absent_from,
                                  absent_to, channel)
  values (fam.tenant_id, fam.id, p_parent, p_child, v_kind, p_type, v_body,
          case when v_kind = 'absence' then p_from end, case when v_kind = 'absence' then p_to end, 'page')
  returning pii.parent_request.id into made;

  insert into pii.parent_request_file (tenant_id, request_id, kind, name, mime, body)
  select fam.tenant_id, made, f ->> 'kind', left(btrim(f ->> 'name'), 120), f ->> 'mime', decode(f ->> 'data', 'base64')
  from jsonb_array_elements(v_files) with ordinality as x (f, n)
  order by x.n;
  return made;
end $$;

-- As ADR 0233's, and a request's type is the one the parent picked (`type_code`), else its kind.
create or replace function internal.ticket_from_request() returns trigger
language plpgsql security definer set search_path = public, pii, pg_temp as $$
declare
  v_code text; v_level integer; v_label text; v_today date; v_ticket uuid;
begin
  if tg_op = 'INSERT' then
    v_today := internal.school_day(new.tenant_id, now());
    select t.code, t.level into v_code, v_level from ticket_type t
    where t.tenant_id = new.tenant_id and t.code = coalesce(new.type_code, new.kind);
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
    insert into ticket_event (tenant_id, ticket_id, kind, actor, level, at)
    values (new.tenant_id, v_ticket, 'opened', 'engine', v_level, new.created_at);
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

-- A form ticket's request, for a member of staff who may see the ticket (`internal.ticket_seen`): the words, the child
-- and their class today, the days of an absence, the parent's first name, the answer, and the files without their
-- bytes. No row for a WhatsApp ticket or one the caller may not see. A named child's read is logged.
create or replace function pii.ticket_form(p_ticket uuid)
returns table (request_id uuid, kind text, type_code text, body text, child_id uuid, child_name text, grade_code text,
               section text, parent_first_name text, absent_from date, absent_to date, sent_at timestamptz,
               answer text, answered_by text, answered_at timestamptz, files jsonb)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with r as (
    select q.* from public.ticket t join pii.parent_request q on q.id = t.request_id
    where t.id = p_ticket and t.tenant_id = public.my_tenant() and internal.ticket_seen(p_ticket)
      and (q.kind <> 'grievance' or pii.may_read_request(q.kind))
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select r.tenant_id, coalesce(current_setting('app.staff_id', true), 'staff'), r.child_id, 'read_ticket_form'
    from r where r.child_id is not null
  )
  select r.id, r.kind, r.type_code, r.body, r.child_id, nullif(btrim(concat_ws(' ', pc.first_name, pc.last_name)), ''),
         sc.grade_code, sc.section, pp.first_name, r.absent_from, r.absent_to, r.created_at, r.answer, r.answered_by,
         r.answered_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'mime', f.mime,
                                                       'size', octet_length(f.body)) order by f.created_at, f.id)
                   from pii.parent_request_file f where f.request_id = r.id), '[]'::jsonb)
  from r
  left join pii.child pc on pc.child_id = r.child_id
  left join pii.parent pp on pp.parent_id = r.parent_id
  left join public.enrolment e on e.child_id = r.child_id
    and e.from_date <= internal.school_day(r.tenant_id, now())
    and (e.to_date is null or e.to_date > internal.school_day(r.tenant_id, now()))
  left join public.school_class sc on sc.id = e.class_id
  limit 1;
end $$;

-- One file of a form ticket, for a member of staff who may see the ticket (a grievance only for its readers,
-- `pii.may_read_request`, as before ADR 0273); no row otherwise. A named child's file read is logged.
create or replace function pii.ticket_form_file(p_ticket uuid, p_file uuid)
returns table (name text, mime text, body bytea)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with f as (
    select x.name, x.mime, x.body, q.tenant_id, q.child_id
    from public.ticket t
    join pii.parent_request q on q.id = t.request_id
    join pii.parent_request_file x on x.request_id = q.id
    where t.id = p_ticket and x.id = p_file and t.tenant_id = public.my_tenant() and internal.ticket_seen(p_ticket)
      and (q.kind <> 'grievance' or pii.may_read_request(q.kind))
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select f.tenant_id, coalesce(current_setting('app.staff_id', true), 'staff'), f.child_id, 'read_ticket_file'
    from f where f.child_id is not null
  )
  select f.name, f.mime, f.body from f;
end $$;

-- Answers a form ticket's request once, for a member of staff who may see the ticket; the ticket closes by the
-- request's trigger. → true when answered, false when it was answered already or is not the caller's to see.
create or replace function pii.ticket_form_answer(p_ticket uuid, p_answer text, p_actor text) returns boolean
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare
  n integer;
begin
  if btrim(coalesce(p_answer, '')) = '' or btrim(coalesce(p_actor, '')) = '' then
    return false;
  end if;
  update pii.parent_request r set answer = btrim(p_answer), answered_by = btrim(p_actor), answered_at = now(),
                                  updated_at = now()
  from public.ticket t
  where t.id = p_ticket and r.id = t.request_id and r.answered_at is null and t.tenant_id = public.my_tenant()
    and internal.ticket_seen(p_ticket) and (r.kind <> 'grievance' or pii.may_read_request(r.kind));
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.access_log (tenant_id, actor, child_id, action)
    select r.tenant_id, btrim(p_actor), r.child_id, 'answer_request'
    from public.ticket t join pii.parent_request r on r.id = t.request_id where t.id = p_ticket;
  end if;
  return n = 1;
end $$;

-- The kinds of message the parent's form offers: the school's active ticket types, less `concern` (old forms only) and
-- `admissions` (not a parent's), in the school's order, with who answers each. The parent's school only.
create or replace function pii.parent_ticket_types(p_parent uuid)
returns table (code text, group_label text, label text, owner_role text, ord integer)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select t.code, t.group_label, t.label, t.owner_role, t.ord
  from public.parent p join public.ticket_type t on t.tenant_id = p.tenant_id
  where p.id = p_parent and t.active and t.code not in ('concern', 'admissions')
  order by t.ord, t.code
$$;

revoke all on function pii.file_parent_request_typed(uuid, uuid, text, text, date, date, jsonb),
  pii.ticket_form(uuid), pii.ticket_form_file(uuid, uuid), pii.ticket_form_answer(uuid, text, text),
  pii.parent_ticket_types(uuid) from public;
revoke all on pii.parent_request_file from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.file_parent_request_typed(uuid, uuid, text, text, date, date, jsonb),
      pii.ticket_form(uuid), pii.ticket_form_file(uuid, uuid), pii.ticket_form_answer(uuid, text, text),
      pii.parent_ticket_types(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on pii.parent_request_file from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on pii.parent_request_file from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'parent_request_file', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
