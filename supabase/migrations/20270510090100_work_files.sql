-- Files in staff chat (ADR 0260, round 2). Follows the Documents precedent (20270422090000_documents.sql): a file is bytes in the
-- database (cap 4 MB, backed up with it, private by construction: no bucket, no public link), served by a route that asks a door.
--
-- * `chat_file`: one row a file put in a chat. It is made when a person attaches it (`message_id` empty) and joined to the message
--   when that is sent. Until then only its maker can open it. A file never sent is swept after a day (the database is on a small
--   plan: nothing is kept that no message shows).
-- * `chat_file_add` puts a file in a thread the person may read; `chat_file` opens one when the person may read its thread;
--   `chat_send` (same signature as before) now takes `p_files` as [{"file_id": "…"}] and keeps [{file_id, name, mime, size}] in
--   `chat_message.files`.
-- * The website writes `chat_file` only through the doors.
--
-- ADDITIVE ONLY: one table, two new functions, one replaced function. Written to run twice.

create table if not exists chat_file (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  thread_id  uuid not null references chat_thread(id) on delete cascade,
  message_id uuid references chat_message(id) on delete set null,
  name       text not null check (btrim(name) <> '' and length(name) <= 200),
  mime       text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
               'text/plain', 'text/csv',
               'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
               'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
               'application/vnd.openxmlformats-officedocument.presentationml.presentation',
               'application/msword', 'application/vnd.ms-excel')),
  size       integer not null check (size between 1 and 4194304),
  body       bytea not null check (octet_length(body) = size),
  made_by    uuid not null references staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chat_file_thread on chat_file (thread_id);
create index if not exists chat_file_message on chat_file (message_id) where message_id is not null;
create index if not exists chat_file_unsent on chat_file (created_at) where message_id is null;

-- Put a file in a chat the person may read (not yet sent). Returns its id.
create or replace function public.chat_file_add(p_thread uuid, p_name text, p_mime text, p_body bytea) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); h chat_thread; v uuid;
begin
  select * into h from chat_thread where id = p_thread and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(p_thread) then raise exception 'that chat was not found'; end if;
  if h.kind = 'notices' and not 'events' = any (public.my_rights()) then
    raise exception 'only leaders post in Staff notices';
  end if;
  if p_body is null or octet_length(p_body) = 0 then raise exception 'that file is empty'; end if;
  if octet_length(p_body) > 4194304 then raise exception 'that file is over 4 MB'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'that file has no name'; end if;
  if p_mime is null or p_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
       'text/plain', 'text/csv',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'application/vnd.openxmlformats-officedocument.presentationml.presentation',
       'application/msword', 'application/vnd.ms-excel') then
    raise exception 'choose a picture, a PDF, or a Word, Excel or PowerPoint file';
  end if;
  -- files attached and never sent are not kept
  delete from chat_file where message_id is null and created_at < now() - interval '1 day';
  insert into chat_file (tenant_id, thread_id, name, mime, size, body, made_by)
  values (h.tenant_id, p_thread, left(btrim(p_name), 200), p_mime, octet_length(p_body), p_body, v_me)
  returning id into v;
  return v;
end $$;

-- One file, to show or download: nothing unless the person may read its chat (and, until it is sent, unless they made it).
create or replace function public.chat_file(p_file uuid)
returns table (name text, mime text, body bytea)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.name, f.mime, f.body
  from chat_file f
  where f.id = p_file and f.tenant_id = public.my_tenant() and internal.work_me() is not null
    and internal.chat_open_to_me(f.thread_id)
    and (f.message_id is not null or f.made_by = internal.work_me())
$$;

-- A message. A mention in a task or event thread brings the person in (Argus 0156); `p_files` is [{"file_id"}]: files the person put in
-- this same chat with chat_file_add and has not yet sent (at most 10).
create or replace function public.chat_send(p_thread uuid, p_body text, p_files jsonb, p_mentions uuid[], p_client_key text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v uuid; h chat_thread; m uuid; v_files jsonb := '[]'; v_ids uuid[];
begin
  select * into h from chat_thread where id = p_thread and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(p_thread) then raise exception 'that chat was not found'; end if;
  if h.kind = 'notices' and not 'events' = any (public.my_rights()) then
    raise exception 'only leaders post in Staff notices';
  end if;
  -- the same key again is the same message: answer with it
  if p_client_key is not null then
    select id into v from chat_message where thread_id = p_thread and client_key = p_client_key;
    if v is not null then return v; end if;
  end if;
  if jsonb_typeof(coalesce(p_files, '[]')) <> 'array' then raise exception 'a file is not one of yours'; end if;
  if jsonb_array_length(coalesce(p_files, '[]')) > 10 then raise exception 'send at most 10 files in one message'; end if;
  if exists (select from jsonb_array_elements(coalesce(p_files, '[]')) f
             where coalesce(f ->> 'file_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'a file is not one of yours';
  end if;
  select coalesce(array_agg(distinct (f ->> 'file_id')::uuid), '{}') into v_ids from jsonb_array_elements(coalesce(p_files, '[]')) f;
  if cardinality(v_ids) > 0 then
    if (select count(*) from chat_file x where x.id = any (v_ids) and x.thread_id = p_thread and x.tenant_id = h.tenant_id
          and x.made_by = v_me and x.message_id is null) <> cardinality(v_ids) then
      raise exception 'a file is not one of yours for this chat, or was already sent';
    end if;
    select jsonb_agg(jsonb_build_object('file_id', x.id, 'name', x.name, 'mime', x.mime, 'size', x.size) order by x.created_at, x.id)
      into v_files from chat_file x where x.id = any (v_ids);
  end if;
  insert into chat_message (tenant_id, thread_id, author_id, body, files, mentions, client_key)
  values (h.tenant_id, p_thread, v_me, coalesce(p_body, ''), v_files,
          array(select distinct x from unnest(coalesce(p_mentions, '{}')) x
                join staff s on s.id = x and s.tenant_id = h.tenant_id and s.active), p_client_key)
  on conflict (thread_id, client_key) where client_key is not null do nothing
  returning id into v;
  if v is null then
    select id into v from chat_message where thread_id = p_thread and client_key = p_client_key;
    return v;
  end if;
  if cardinality(v_ids) > 0 then
    update chat_file set message_id = v, updated_at = now() where id = any (v_ids);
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

revoke all on function public.chat_file_add(uuid, text, text, bytea), public.chat_file(uuid) from public;
revoke all on chat_file from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site writes chat files only through the doors
    revoke insert, update, delete, truncate on chat_file from app_web;
    grant execute on function public.chat_file_add(uuid, text, text, bytea), public.chat_file(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select (id, tenant_id, thread_id, message_id, name, mime, size, made_by, created_at) on chat_file to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on chat_file from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on chat_file from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'chat_file', null, null, null, 'school_wide', 'a file or picture a member of staff attached in a staff chat (bytes, name, type, size); staff are told not to put children''s details here; the site writes it only through chat_file_add and opens it only through chat_file, which keeps to who may read each chat')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
