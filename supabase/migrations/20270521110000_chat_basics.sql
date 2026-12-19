-- Staff chat basics (ADR 0261; Nimish, 19 Dec 2026: staff must prefer the console's chat to WhatsApp). What WhatsApp has and Work chat lacked:
--
-- * reply to one message (`chat_message.reply_to`, the same thread only), edit one's own words for 15 minutes (the earlier words are
--   kept in `chat_message.edits`), delete one's own message (or, in a room or Staff notices, a leader's or the room admin's), "Seen by".
-- * voice notes: an audio file in `chat_file` (4 MB, at most 300 seconds), its words (`chat_message.heard`) written once by the author
--   after the engine has turned the recording into words.
-- * search over the words and the heard words of every chat the person reads (`chat_search`), and muting a chat (`chat_member.muted_until`).
-- * the 4-second poll sees an edit, a delete, a heard voice note and someone reading (`chat_thread.touched_at`).
--
-- Everything is a column or a door; no table is added. `chat_send` and `chat_file_add` gain a last argument with a default, so a caller
-- with the old arguments still works. `chats_list` and `chat_messages` return more columns. Written to run twice.

alter table chat_message add column if not exists reply_to uuid references chat_message(id) on delete set null;
alter table chat_message add column if not exists edited_at timestamptz;
alter table chat_message add column if not exists edits jsonb not null default '[]' check (jsonb_typeof(edits) = 'array');
alter table chat_message add column if not exists heard text check (length(heard) <= 4000);
alter table chat_message add column if not exists withdrawn_by uuid references staff(id);
create index if not exists chat_message_reply on chat_message (reply_to) where reply_to is not null;

alter table chat_member add column if not exists muted_until timestamptz;
-- a row made only by muting a class, event, task or notices chat is no membership: it grants no reading (see chat_mute)
alter table chat_member add column if not exists via_mute boolean not null default false;
alter table chat_thread add column if not exists touched_at timestamptz;

alter table chat_file add column if not exists secs smallint check (secs between 1 and 300);
alter table chat_file drop constraint if exists chat_file_mime_check;
alter table chat_file drop constraint if exists chat_file_mime_ok;
alter table chat_file add constraint chat_file_mime_ok check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword', 'application/vnd.ms-excel',
  'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg')) not valid;
alter table chat_file validate constraint chat_file_mime_ok;

-- ------------------------------------------------------------------ who reads a thread

-- Whether the signed-in person may open a thread (work.sql's rule): only the event branch changes. A member row made by muting
-- (`via_mute`) is not membership, so muting an event chat one can read never lets one read it after the task or event has moved on.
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
            or exists (select from chat_member m where m.thread_id = h.id and m.staff_id = w.me and m.left_at is null and not m.via_mute)))
      or (h.kind = 'task' and internal.task_open_to_me(h.task_id))))
$$;



-- Every active member of staff who can read a thread, by the same facts chat_people shows: the members of a direct chat or room, the
-- class's grants today, the event's owner and task people, the task's owner and asker, everyone for Staff notices. Not checked against the
-- signed-in person: the doors that call it do that.
create or replace function internal.chat_reader_ids(p_thread uuid) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id
  from chat_thread h
  join staff s on s.tenant_id = h.tenant_id and s.active
  left join chat_member cm on cm.thread_id = h.id and cm.staff_id = s.id and cm.left_at is null and not cm.via_mute
  where h.id = p_thread and (
        cm.staff_id is not null
     or h.kind = 'notices'
     or (h.kind = 'class' and exists (select from staff_role_grant g where g.staff_id = s.id and g.school_class_id = h.school_class_id
          and g.valid_from <= internal.school_day(h.tenant_id, now()) and (g.valid_to is null or g.valid_to > internal.school_day(h.tenant_id, now()))))
     or (h.kind = 'event' and (exists (select from school_event e where e.id = h.event_id and e.owner_id = s.id)
          or exists (select from task t where t.event_id = h.event_id and s.id in (t.owner_id, t.asked_by))))
     or (h.kind = 'task' and exists (select from task t where t.id = h.task_id and s.id in (t.owner_id, t.asked_by))))
$$;

create or replace function public.chat_people(p_thread uuid)
returns table (staff_id uuid, name text, is_admin boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, ps.name, coalesce(cm.is_admin, false)
  from chat_thread h
  join staff s on s.tenant_id = h.tenant_id and s.active
  join pii.staff ps on ps.staff_id = s.id
  left join chat_member cm on cm.thread_id = h.id and cm.staff_id = s.id and cm.left_at is null
  where h.id = p_thread and internal.chat_open_to_me(p_thread)
    and s.id in (select internal.chat_reader_ids(p_thread))
  order by ps.name
$$;

-- A chat's name for one person: its title, the class, the event, the task, or the other person of a direct chat.
create or replace function internal.chat_title(p_thread uuid, p_me uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(h.title, case h.kind when 'class' then (select internal.class_label(c.grade_code, c.section) from school_class c where c.id = h.school_class_id)
                                       when 'event' then (select e.name from school_event e where e.id = h.event_id)
                                       when 'task' then (select t.title from task t where t.id = h.task_id)
                                       when 'direct' then (select ps.name from chat_member m join pii.staff ps on ps.staff_id = m.staff_id
                                                           where m.thread_id = h.id and m.staff_id <> p_me limit 1) end)
  from chat_thread h where h.id = p_thread
$$;

-- ------------------------------------------------------------------ files (voice notes)

drop function if exists public.chat_file_add(uuid, text, text, bytea);
-- Put a file in a chat the person may read (not yet sent). `p_secs` is a voice note's length in seconds (1 to 300). Returns its id.
create or replace function public.chat_file_add(p_thread uuid, p_name text, p_mime text, p_body bytea, p_secs integer default null) returns uuid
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
       'application/msword', 'application/vnd.ms-excel', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg') then
    raise exception 'choose a picture, a PDF, or a Word, Excel or PowerPoint file';
  end if;
  if p_mime like 'audio/%' and (p_secs is null or p_secs not between 1 and 300) then
    raise exception 'a voice note can be 5 minutes at most';
  end if;
  -- files attached and never sent are not kept
  delete from chat_file where message_id is null and created_at < now() - interval '1 day';
  insert into chat_file (tenant_id, thread_id, name, mime, size, body, made_by, secs)
  values (h.tenant_id, p_thread, left(btrim(p_name), 200), p_mime, octet_length(p_body), p_body, v_me,
          case when p_mime like 'audio/%' then p_secs end)
  returning id into v;
  return v;
end $$;

-- One file, to show or download: nothing unless the person may read its chat (and, until it is sent, unless they made it); nothing of a deleted message.
create or replace function public.chat_file(p_file uuid)
returns table (name text, mime text, body bytea)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.name, f.mime, f.body
  from chat_file f
  where f.id = p_file and f.tenant_id = public.my_tenant() and internal.work_me() is not null
    and internal.chat_open_to_me(f.thread_id)
    and (f.message_id is not null or f.made_by = internal.work_me())
    and not exists (select from chat_message m where m.id = f.message_id and m.withdrawn_at is not null)
$$;

-- ------------------------------------------------------------------ sending, reading, the poll

drop function if exists public.chat_send(uuid, text, jsonb, uuid[], text);
-- A message. `p_reply_to` is a message of this same chat. A mention in a task or event thread brings the person in (Argus 0156);
-- `p_files` is [{"file_id"}]: files the person put in this same chat with chat_file_add and has not yet sent (at most 10).
create or replace function public.chat_send(p_thread uuid, p_body text, p_files jsonb, p_mentions uuid[], p_client_key text, p_reply_to uuid default null)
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
  if p_reply_to is not null and not exists (select from chat_message r where r.id = p_reply_to and r.thread_id = p_thread and r.kind = 'text'
                                              and r.withdrawn_at is null) then
    raise exception 'you can reply only to a message of this chat that is still there';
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
    select jsonb_agg(jsonb_build_object('file_id', x.id, 'name', x.name, 'mime', x.mime, 'size', x.size)
                     || case when x.secs is not null then jsonb_build_object('secs', x.secs) else '{}'::jsonb end
                     order by x.created_at, x.id)
      into v_files from chat_file x where x.id = any (v_ids);
  end if;
  insert into chat_message (tenant_id, thread_id, author_id, body, files, mentions, client_key, reply_to)
  values (h.tenant_id, p_thread, v_me, coalesce(p_body, ''), v_files,
          array(select distinct x from unnest(coalesce(p_mentions, '{}')) x
                join staff s on s.id = x and s.tenant_id = h.tenant_id and s.active), p_client_key, p_reply_to)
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
  on conflict (thread_id, staff_id) do update set read_upto = clock_timestamp(), left_at = null, via_mute = false, updated_at = now();
  if h.kind in ('task', 'event') then
    foreach m in array coalesce(p_mentions, '{}') loop
      insert into chat_member (thread_id, staff_id, tenant_id)
      select p_thread, s.id, h.tenant_id from staff s where s.id = m and s.tenant_id = h.tenant_id and s.active
      on conflict (thread_id, staff_id) do update set left_at = null, via_mute = false;
    end loop;
  end if;
  return v;
end $$;

-- Read up to now. When this takes in a message someone else wrote, the thread is touched, so the writer's open page (the poll) sees "Seen by"
-- move; reading nothing new touches nothing, so two open pages never keep each other busy.
create or replace function public.chat_read(p_thread uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_prev timestamptz; v_new boolean;
begin
  if not internal.chat_open_to_me(p_thread) then return; end if;
  select coalesce(read_upto, joined_at) into v_prev from chat_member where thread_id = p_thread and staff_id = v_me;
  v_new := exists (select from chat_message m where m.thread_id = p_thread and m.kind = 'text' and m.withdrawn_at is null
                     and m.author_id is distinct from v_me and m.created_at > coalesce(v_prev, '-infinity'));
  insert into chat_member (thread_id, staff_id, tenant_id, read_upto) values (p_thread, v_me, public.my_tenant(), clock_timestamp())
  on conflict (thread_id, staff_id) do update set read_upto = clock_timestamp(), updated_at = now();
  if v_new then update chat_thread set touched_at = clock_timestamp() where id = p_thread; end if;
end $$;

-- The small poll an open page makes: the newest stamp (a message, an edit, a delete, someone reading) in each thread the person reads, since a moment.
create or replace function public.chat_since(p_after timestamptz)
returns table (thread_id uuid, last_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select h.id, greatest(h.last_at, h.touched_at) from chat_thread h
  where h.tenant_id = public.my_tenant() and greatest(h.last_at, h.touched_at) > p_after and internal.chat_open_to_me(h.id)
$$;

-- ------------------------------------------------------------------ lists

drop function if exists public.chats_list();
-- Every thread the person reads that has a message, or is theirs (direct, room): newest first, with unread counts, and until when it is muted.
create or replace function public.chats_list()
returns table (id uuid, kind text, title text, last_at timestamptz, last_line text, last_by text, unread integer,
               mentions_me integer, school_class_id uuid, event_id uuid, task_id uuid, muted_until timestamptz, changed_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select internal.work_me() as id)
  select h.id, h.kind, internal.chat_title(h.id, me.id),
         h.last_at, lm.body, lp.name,
         (select count(*)::integer from chat_message m where m.thread_id = h.id and m.kind = 'text' and m.withdrawn_at is null
            and m.author_id is distinct from me.id and m.created_at > coalesce(cm.read_upto, cm.joined_at, '-infinity')),
         (select count(*)::integer from chat_message m where m.thread_id = h.id and me.id = any (m.mentions) and m.withdrawn_at is null
            and m.created_at > coalesce(cm.read_upto, '-infinity')),
         h.school_class_id, h.event_id, h.task_id,
         case when cm.muted_until > now() then cm.muted_until end,
         greatest(h.last_at, h.touched_at)
  from me
  join chat_thread h on h.tenant_id = public.my_tenant()
  left join chat_member cm on cm.thread_id = h.id and cm.staff_id = me.id
  left join lateral (select case when m.body <> '' then m.body when m.files -> 0 ->> 'mime' like 'audio/%' then 'Voice note' else 'Attachment' end as body, m.author_id
                     from chat_message m where m.thread_id = h.id and m.withdrawn_at is null
                     order by m.created_at desc limit 1) lm on true
  left join pii.staff lp on lp.staff_id = lm.author_id
  where me.id is not null and (h.last_at is not null or h.kind in ('direct', 'room', 'notices'))
    and internal.chat_open_to_me(h.id)
  order by h.last_at desc nulls last
$$;

drop function if exists public.chat_messages(uuid, timestamptz, integer);
-- A thread's messages, newest last, older than p_before when given (scrolling back): with the quoted message of a reply, the edit time
-- (`edit_until`: how long the writer may still edit), the words heard in a voice note, and for the person's own lines how many of those who
-- read the thread have read them (`seen_n` of `seen_of`).
create or replace function public.chat_messages(p_thread uuid, p_before timestamptz, p_limit integer)
returns table (id uuid, author_id uuid, author text, kind text, body text, files jsonb, mentions uuid[], task_id uuid,
               task_title text, task_state text, created_at timestamptz, withdrawn boolean,
               reply_to uuid, reply_author text, reply_body text, reply_gone boolean,
               edited_at timestamptz, edit_until timestamptz, heard text, seen_n integer, seen_of integer, may_remove boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select internal.work_me() as id, 'events' = any (public.my_rights()) as leads),
  readers as (select r as staff_id from internal.chat_reader_ids(p_thread) r where r is distinct from (select id from me)),
  mine as (select cm.is_admin and cm.left_at is null as admin, cm.joined_at from chat_member cm
           where cm.thread_id = p_thread and cm.staff_id = (select id from me))
  select * from (
    select m.id, m.author_id, ps.name, m.kind, case when m.withdrawn_at is null then m.body else '' end,
           case when m.withdrawn_at is null then m.files else '[]' end, m.mentions, m.task_id, t.title, t.state,
           m.created_at, m.withdrawn_at is not null,
           m.reply_to, case when h.kind = 'room' and rm.created_at < coalesce(mine.joined_at, '-infinity') then null else rps.name end,
           case when rm.id is null or rm.withdrawn_at is not null
                     or (h.kind = 'room' and rm.created_at < coalesce(mine.joined_at, '-infinity')) then ''
                else coalesce(nullif(left(split_part(btrim(rm.body), E'\n', 1), 140), ''),
                              case when jsonb_array_length(rm.files) = 0 then ''
                                   when rm.files -> 0 ->> 'mime' like 'audio/%' then 'Voice note' else 'Attachment' end) end,
           rm.id is not null and rm.withdrawn_at is not null,
           m.edited_at,
           case when m.author_id = me.id and m.kind = 'text' and m.withdrawn_at is null then m.created_at + interval '15 minutes' end,
           case when m.withdrawn_at is null then m.heard end,
           case when m.author_id = me.id and m.kind = 'text' and m.withdrawn_at is null then
             (select count(*)::integer from readers r join chat_member c on c.thread_id = p_thread and c.staff_id = r.staff_id
              where c.read_upto >= m.created_at) end,
           case when m.author_id = me.id and m.kind = 'text' and m.withdrawn_at is null then (select count(*)::integer from readers) end,
           m.kind = 'text' and m.withdrawn_at is null
             and (m.author_id = me.id or (h.kind in ('room', 'notices') and (me.leads or coalesce(mine.admin, false))))
    from me
    cross join chat_message m
    join chat_thread h on h.id = m.thread_id
    left join mine on true
    left join pii.staff ps on ps.staff_id = m.author_id
    left join task t on t.id = m.task_id
    left join chat_message rm on rm.id = m.reply_to
    left join pii.staff rps on rps.staff_id = rm.author_id
    where m.thread_id = p_thread and internal.chat_open_to_me(p_thread)
      and (p_before is null or m.created_at < p_before)
      -- a newcomer to a room reads from when they joined (Argus 0126); work threads show their whole history
      and (h.kind not in ('room') or m.created_at >= coalesce(mine.joined_at, '-infinity'))
    order by m.created_at desc
    limit least(coalesce(p_limit, 60), 500)) x
  order by created_at
$$;

-- ------------------------------------------------------------------ the new doors

-- Change the words of one's own message, for 15 minutes after it was sent. The earlier words are kept in `edits`.
create or replace function public.chat_edit(p_message uuid, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); m chat_message; v_body text := btrim(coalesce(p_body, ''));
begin
  select * into m from chat_message where id = p_message and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(m.thread_id) then raise exception 'that message was not found'; end if;
  if m.kind <> 'text' or m.author_id is distinct from v_me then raise exception 'you can edit only your own messages'; end if;
  if m.withdrawn_at is not null then raise exception 'that message was deleted'; end if;
  if clock_timestamp() > m.created_at + interval '15 minutes' then raise exception 'a message can be edited for 15 minutes after it is sent'; end if;
  if v_body = '' and jsonb_array_length(m.files) = 0 then raise exception 'write something first'; end if;
  if length(v_body) > 4000 then raise exception 'that message is too long; keep it under 4000 letters'; end if;
  if v_body = m.body then return; end if;
  update chat_message set body = v_body, edited_at = clock_timestamp(), updated_at = now(),
         edits = edits || jsonb_build_array(jsonb_build_object('body', m.body, 'at', clock_timestamp()))
  where id = p_message;
  update chat_thread set touched_at = clock_timestamp() where id = m.thread_id;
end $$;

-- Delete a message: its writer any time; in a room or Staff notices also a leader (right `events`) or the room's admin.
-- It stays in the database (`withdrawn_at`, `withdrawn_by`) and shows to readers as "Message deleted".
create or replace function public.chat_withdraw(p_message uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); m chat_message; h chat_thread;
begin
  select * into m from chat_message where id = p_message and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(m.thread_id) then raise exception 'that message was not found'; end if;
  select * into h from chat_thread where id = m.thread_id;
  if m.kind <> 'text' then raise exception 'that line cannot be deleted'; end if;
  if m.author_id is distinct from v_me and not (h.kind in ('room', 'notices') and (
       'events' = any (public.my_rights())
       or exists (select from chat_member c where c.thread_id = h.id and c.staff_id = v_me and c.is_admin and c.left_at is null))) then
    raise exception 'you can delete only your own messages';
  end if;
  if m.withdrawn_at is not null then return; end if;
  update chat_message set withdrawn_at = clock_timestamp(), withdrawn_by = v_me, updated_at = now() where id = p_message;
  update chat_thread set touched_at = clock_timestamp() where id = m.thread_id;
end $$;

-- Who has read one of one's own messages: everyone who reads the thread but the writer, with when each read up to it (null: not yet).
create or replace function public.chat_seen(p_message uuid)
returns table (staff_id uuid, name text, seen boolean, seen_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); m chat_message;
begin
  select * into m from chat_message where id = p_message and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(m.thread_id) then raise exception 'that message was not found'; end if;
  if m.kind <> 'text' or m.author_id is distinct from v_me then raise exception 'you can see who has read only your own messages'; end if;
  return query
  select r, ps.name, coalesce(c.read_upto >= m.created_at, false), case when c.read_upto >= m.created_at then c.read_upto end
  from internal.chat_reader_ids(m.thread_id) r
  join pii.staff ps on ps.staff_id = r
  left join chat_member c on c.thread_id = m.thread_id and c.staff_id = r
  where r <> v_me
  order by coalesce(c.read_upto >= m.created_at, false) desc, ps.name;
end $$;

-- Search the words (and the heard words of voice notes) of every chat the person reads: newest first, at most 50. `behind` is how many
-- messages of that chat are newer, so the page can open the chat far enough back to show the hit.
create or replace function public.chat_search(p_q text)
returns table (message_id uuid, thread_id uuid, chat text, author text, created_at timestamptz, snippet text, behind integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_q text := btrim(coalesce(p_q, '')); v_pat text;
begin
  if length(v_q) < 2 then raise exception 'type at least 2 letters to search'; end if;
  v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
  with hits as (
    select m.* from chat_message m
    where m.tenant_id = public.my_tenant() and m.kind = 'text' and m.withdrawn_at is null
      and (m.body ilike v_pat or coalesce(m.heard, '') ilike v_pat)
  ), ok as (
    select h.id, h.kind from chat_thread h where h.id in (select x.thread_id from hits x) and internal.chat_open_to_me(h.id)
  )
  select m.id, m.thread_id, internal.chat_title(m.thread_id, v_me), ps.name, m.created_at,
         case when pos > 40 then '…' else '' end || substr(src, greatest(1, pos - 40), 140)
           || case when pos - 40 + 140 < length(src) then '…' else '' end,
         (select count(*)::integer from chat_message x where x.thread_id = m.thread_id and x.created_at > m.created_at and x.withdrawn_at is null)
  from hits m
  join ok on ok.id = m.thread_id
  left join chat_member cm on cm.thread_id = m.thread_id and cm.staff_id = v_me
  left join pii.staff ps on ps.staff_id = m.author_id
  cross join lateral (select regexp_replace(case when m.body ilike v_pat then m.body else m.heard end, '\s+', ' ', 'g') as src) s
  cross join lateral (select greatest(position(lower(v_q) in lower(s.src)), 1) as pos) p
  where ok.kind <> 'room' or m.created_at >= coalesce(cm.joined_at, '-infinity')
  order by m.created_at desc
  limit 50;
end $$;

-- Mute a chat for the person: '8h', '1w', 'always' or 'unmute'. A muted chat sends them no push but for a mention of them.
create or replace function public.chat_mute(p_thread uuid, p_for text) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); v_until timestamptz;
begin
  if not internal.chat_open_to_me(p_thread) then raise exception 'that chat was not found'; end if;
  v_until := case p_for when 'unmute' then null when '8h' then now() + interval '8 hours' when '1w' then now() + interval '7 days'
                        when 'always' then '9000-01-01'::timestamptz else null end;
  if p_for not in ('unmute', '8h', '1w', 'always') then raise exception 'choose 8 hours, 1 week, always or unmute'; end if;
  if v_until is null then
    update chat_member set muted_until = null, updated_at = now() where thread_id = p_thread and staff_id = v_me;
  else
    -- a class, event, task or notices chat has no member row until now: one is made that has read nothing yet and is no membership
    -- (via_mute): it only keeps the mute, so reading still follows the grant, the event or the task
    insert into chat_member (thread_id, staff_id, tenant_id, joined_at, muted_until, via_mute)
    values (p_thread, v_me, public.my_tenant(), '2000-01-01', v_until, true)
    on conflict (thread_id, staff_id) do update set muted_until = v_until, updated_at = now();
  end if;
  return v_until;
end $$;

-- The recording of the person's own voice note that has no words yet, for the site to send to the engine to be turned into words.
create or replace function public.chat_voice(p_message uuid)
returns table (name text, mime text, body bytea)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.name, f.mime, f.body
  from chat_message m join chat_file f on f.message_id = m.id
  where m.id = p_message and m.tenant_id = public.my_tenant() and m.author_id = internal.work_me() and m.heard is null
    and m.withdrawn_at is null and f.mime like 'audio/%' and internal.chat_open_to_me(m.thread_id)
  order by f.created_at limit 1
$$;

-- The words heard in one's own voice note, kept once. Nothing is written for empty words.
create or replace function public.chat_heard(p_message uuid, p_words text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.work_need(); m chat_message; v_words text := left(btrim(coalesce(p_words, '')), 4000);
begin
  select * into m from chat_message where id = p_message and tenant_id = public.my_tenant();
  if not found or not internal.chat_open_to_me(m.thread_id) then raise exception 'that message was not found'; end if;
  if m.author_id is distinct from v_me then raise exception 'only the writer of a voice note keeps its words'; end if;
  if v_words = '' or m.heard is not null or m.withdrawn_at is not null
     or not exists (select from chat_file f where f.message_id = m.id and f.mime like 'audio/%') then return; end if;
  update chat_message set heard = v_words, updated_at = now() where id = p_message;
  update chat_thread set touched_at = clock_timestamp() where id = m.thread_id;
end $$;

-- ------------------------------------------------------------------ rights

revoke all on function internal.chat_reader_ids(uuid), internal.chat_title(uuid, uuid) from public;
revoke all on function public.chat_file_add(uuid, text, text, bytea, integer), public.chat_file(uuid),
  public.chat_send(uuid, text, jsonb, uuid[], text, uuid), public.chat_read(uuid), public.chat_since(timestamptz),
  public.chats_list(), public.chat_messages(uuid, timestamptz, integer), public.chat_people(uuid),
  public.chat_edit(uuid, text), public.chat_withdraw(uuid), public.chat_seen(uuid), public.chat_search(text),
  public.chat_mute(uuid, text), public.chat_voice(uuid), public.chat_heard(uuid, text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.chat_file_add(uuid, text, text, bytea, integer), public.chat_file(uuid),
      public.chat_send(uuid, text, jsonb, uuid[], text, uuid), public.chat_read(uuid), public.chat_since(timestamptz),
      public.chats_list(), public.chat_messages(uuid, timestamptz, integer), public.chat_people(uuid),
      public.chat_edit(uuid, text), public.chat_withdraw(uuid), public.chat_seen(uuid), public.chat_search(text),
      public.chat_mute(uuid, text), public.chat_voice(uuid), public.chat_heard(uuid, text) to app_web;
  end if;
end $$;

select internal.apply_conventions();
