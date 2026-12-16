-- Messages to parents (ADR 0243; Nimish, 16 Dec 2026: "can we develop a feature ... where we can send bulk emails to them
-- with certain filters ... want to start having communication also being managed through the platform"). One message is
-- written once and goes to the families it is for, by any of three ways: their Home page (a `school_notice`), email
-- (from the school's Gmail) and WhatsApp (a Meta-approved template, through Chatwoot so replies land on the parent desk).
--
--   * `parent_message`: what was written (title, words in a little Markdown: **bold**, _italic_, "- " lists, links; one PDF or
--     picture of up to 4 MB, sent as the email's attachment and the WhatsApp message's header), a link, the ways it goes, who it is for (`audience`: grades,
--     campuses, classes, fees overdue or clear, both parents or one a family) and where it stands. The words, ways and
--     audience are never changed: a change is a new message. Never deleted.
--   * `parent_message_send`: one row a parent a way, frozen when the message is approved; the engine sends it and writes
--     `sent` or `failed`. No phone, no email and no name here: the engine reads the address from `pii.parent` when it sends.
--   * Three gates, in the database: a test to the writer's own phone/email (`tested_at`, written by the engine); for
--     WhatsApp, Meta's approval of the template (`template_state = 'approved'`, written by the engine); then an Owner
--     presses Approve and send (`message_approve`). Nothing reaches a parent before all three.
--   * Doors for the site: `message_reach` (the live count), `message_draft`, `message_approve`, `message_stop`. Each needs
--     the right `notices`; approving also needs the role Owner (the founders). The site reads both tables directly
--     (no names, no addresses).
--
-- ADDITIVE ONLY: two tables, their guard, seven functions. Written to run twice.

create table if not exists parent_message (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  title           text not null check (btrim(title) <> '' and length(title) <= 60),
  body            text not null check (btrim(body) <> '' and length(body) <= 1000),
  link            text check (link is null or link ~ '^https://[^\s]+$'),
  file_name       text check (file_name is null or (btrim(file_name) <> '' and length(file_name) <= 120)),
  file_mime       text check (file_mime is null or file_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  file_body       bytea check (file_body is null or octet_length(file_body) <= 4194304),
  channels        text[] not null check (cardinality(channels) > 0 and channels <@ array['home', 'email', 'whatsapp']),
  audience        jsonb not null default '{}',
  state           text not null default 'draft' check (state in ('draft', 'sending', 'sent', 'stopped')),
  template_name   text,
  template_id     text,
  template_state  text check (template_state in ('submitted', 'approved', 'rejected')),
  template_reason text,
  tested_at       timestamptz,
  tested_by       uuid references staff(id),
  approved_at     timestamptz,
  approved_by     uuid references staff(id),
  notice_id       uuid,  -- the Home page notice it made (school_notice.id); no foreign key, so the notices' own tests and tidy-ups stand alone
  created_by      uuid not null references staff(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((approved_at is null) = (approved_by is null)),
  check ((tested_at is null) = (tested_by is null)),
  check ((file_body is null) = (file_name is null) and (file_body is null) = (file_mime is null))
);
create index if not exists parent_message_tenant_idx on parent_message (tenant_id, created_at desc);
create index if not exists parent_message_template_idx on parent_message (template_state) where 'whatsapp' = any (channels);
comment on table parent_message is 'A message to parents (ADR 0243): written once, sent by Home page, email and/or WhatsApp after a test, Meta''s approval (WhatsApp) and an Owner''s approval. Never deleted.';

create table if not exists parent_message_send (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  message_id  uuid not null references parent_message(id),
  family_id   uuid not null references family(id),
  parent_id   uuid not null references parent(id),
  channel     text not null check (channel in ('email', 'whatsapp')),
  state       text not null default 'queued' check (state in ('queued', 'sent', 'failed', 'stopped')),
  error       text check (error is null or length(error) <= 200),
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (message_id, parent_id, channel)
);
create index if not exists parent_message_send_queue_idx on parent_message_send (channel, created_at) where state = 'queued';
create index if not exists parent_message_send_sent_idx on parent_message_send (channel, sent_at) where state = 'sent';
create index if not exists parent_message_send_family_idx on parent_message_send (family_id);
comment on table parent_message_send is 'One parent, one way, one message (ADR 0243): queued at approval, then sent or failed by the engine. No address and no name: the engine reads them from pii.parent as it sends.';

-- What a message says, the ways and who it is for are never changed; a message is never deleted.
create or replace function internal.parent_message_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a message to parents is never deleted';
  end if;
  if (new.title, new.body, new.link, new.channels, new.audience, new.created_by, new.created_at, new.tenant_id, new.file_name,
      new.file_mime, md5(new.file_body))
     is distinct from (old.title, old.body, old.link, old.channels, old.audience, old.created_by, old.created_at, old.tenant_id,
      old.file_name, old.file_mime, md5(old.file_body)) then
    raise exception 'a message''s words, ways and audience are never changed: write a new one';
  end if;
  if old.state in ('sent', 'stopped') and new.state is distinct from old.state then
    raise exception 'a message that was sent or stopped stays so';
  end if;
  if new.state = 'sending' and old.state = 'draft' and new.approved_at is null then
    raise exception 'a message is sent only once an Owner approves it';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists parent_message_a_guard on parent_message;
create trigger parent_message_a_guard before update or delete on parent_message
  for each row execute function internal.parent_message_guard();
drop trigger if exists parent_message_no_truncate on parent_message;
create trigger parent_message_no_truncate before truncate on parent_message
  for each statement execute function internal.forbid_change();
drop trigger if exists parent_message_send_no_truncate on parent_message_send;
create trigger parent_message_send_no_truncate before truncate on parent_message_send
  for each statement execute function internal.forbid_change();

-- The one rule of who a message is for: the parents of the families with a child in school now that every filter keeps.
-- `audience`: {"grades": [...], "campuses": [uuid...], "classes": [uuid...], "fees": "overdue"|"clear",
-- "email_parents": "both"|"one", "whatsapp_parents": "both"|"one"} (each filter absent or empty = everyone; email goes to
-- both parents and WhatsApp to one a family unless said otherwise: Nimish, 16 Dec, one WhatsApp a family keeps a send under
-- Meta's 250 a day). "One": a family's first-listed parent who has that address.
-- Returns, a parent, whether the email and the WhatsApp go to them; never the addresses themselves.
create or replace function internal.message_audience(p_tenant uuid, p_audience jsonb)
returns table (parent_id uuid, family_id uuid, has_email boolean, has_phone boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with a as (
    select coalesce(array(select jsonb_array_elements_text(p_audience -> 'grades')), '{}') as grades,
           coalesce(array(select jsonb_array_elements_text(p_audience -> 'campuses'))::uuid[], '{}') as campuses,
           coalesce(array(select jsonb_array_elements_text(p_audience -> 'classes'))::uuid[], '{}') as classes,
           p_audience ->> 'fees' as fees,
           coalesce(p_audience ->> 'email_parents', 'both') as email_parents,
           coalesce(p_audience ->> 'whatsapp_parents', 'one') as whatsapp_parents,
           internal.school_day(p_tenant, now()) as today
  ), fam as (
    select distinct fc.family_id
    from a, family_child fc
    join child_now c on c.id = fc.child_id and c.active and c.tenant_id = p_tenant
    left join child_grade g on g.child_id = c.id
    where fc.tenant_id = p_tenant
      and (cardinality(a.grades) = 0 or c.band = any (a.grades))
      and (cardinality(a.campuses) = 0 or g.campus_id = any (a.campuses))
      and (cardinality(a.classes) = 0 or c.class_id = any (a.classes))
  ), kept as (
    select f.family_id from fam f, a
    where a.fees is null
       or (a.fees = 'overdue') = exists (select from fee_due_step s where s.family_id = f.family_id
                                         and s.due_on <= a.today and s.amount > s.paid)
  ), par as (
    select p.id as parent_id, p.family_id,
           nullif(btrim(pp.email), '') is not null as has_email,
           nullif(btrim(pp.phone), '') is not null as has_phone,
           row_number() over (partition by p.family_id order by (nullif(btrim(pp.email), '') is not null) desc, p.created_at, p.id) as ne,
           row_number() over (partition by p.family_id order by (nullif(btrim(pp.phone), '') is not null) desc, p.created_at, p.id) as np
    from kept k join parent p on p.family_id = k.family_id and p.tenant_id = p_tenant
    join pii.parent pp on pp.parent_id = p.id
  )
  select x.* from (
    select par.parent_id, par.family_id,
           par.has_email and (a.email_parents <> 'one' or par.ne = 1) as has_email,
           par.has_phone and (a.whatsapp_parents <> 'one' or par.np = 1) as has_phone
    from par, a) x
  where x.has_email or x.has_phone or not exists (select from par p2 where p2.family_id = x.family_id and (p2.has_email or p2.has_phone))
$$;

-- WhatsApp chats the school may still start in Meta's moving 24 hours: the config's cap (`messages.whatsapp_day`, else 240,
-- under Meta's 250 for an unverified business, which the admissions number shares) less what was sent in the last 24 hours.
create or replace function internal.whatsapp_left(p_tenant uuid) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(0, coalesce((select (c.value #>> '{}')::int from config c where c.tenant_id = p_tenant and c.key = 'messages.whatsapp_day'), 240)
         - (select count(*) from parent_message_send s where s.tenant_id = p_tenant and s.channel = 'whatsapp'
            and s.state = 'sent' and s.sent_at > now() - interval '24 hours')::int)
$$;

create or replace function internal.message_writer() returns record
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me record;
begin
  select * into me from internal.resolve_staff();
  if me.staff_id is null or not ('notices' = any (public.my_rights())) then
    raise exception 'only someone who may write notices can message parents';
  end if;
  return me;
end $$;

-- How many a message for this audience reaches: families, emails, WhatsApp numbers, WhatsApp chats left today, and
-- families with no address at all (their Home page only).
create or replace function public.message_reach(p_audience jsonb)
returns table (families integer, emails integer, phones integer, whatsapp_left integer, no_address integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me record; t uuid;
begin
  me := internal.message_writer();
  select s.tenant_id into t from internal.resolve_staff() s;
  return query
    select count(distinct m.family_id)::int, count(*) filter (where m.has_email)::int,
           count(*) filter (where m.has_phone)::int, internal.whatsapp_left(t),
           (count(distinct m.family_id) - count(distinct m.family_id) filter (where m.has_email or m.has_phone))::int
    from internal.message_audience(t, coalesce(p_audience, '{}')) m;
end $$;

-- Writes a message as a draft, as the signed-in person. Refused: a title over 60 characters, words over 1,000, a link
-- that is not https, no way to send it, an audience that reaches nobody.
create or replace function public.message_draft(p_title text, p_body text, p_link text, p_channels text[], p_audience jsonb,
  p_file_name text default null, p_file_mime text default null, p_file_body bytea default null)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; t uuid; ch text[]; new_id uuid;
begin
  me := internal.message_writer();
  select s.tenant_id into t from internal.resolve_staff() s;
  ch := array(select distinct x from unnest(coalesce(p_channels, '{}')) x order by x);
  if btrim(coalesce(p_title, '')) = '' or length(btrim(p_title)) > 60 then
    raise exception 'a message needs a title of up to 60 characters';
  end if;
  if btrim(coalesce(p_body, '')) = '' or length(btrim(p_body)) > 1000 then
    raise exception 'a message needs words of up to 1000 characters';
  end if;
  if nullif(btrim(coalesce(p_link, '')), '') is not null and btrim(p_link) !~ '^https://[^\s]+$' then
    raise exception 'a link starts with https://';
  end if;
  if p_file_body is not null and (octet_length(p_file_body) > 4194304
     or coalesce(p_file_mime, '') not in ('application/pdf', 'image/jpeg', 'image/png') or btrim(coalesce(p_file_name, '')) = '') then
    raise exception 'an attachment is one PDF, JPG or PNG of up to 4 MB';
  end if;
  if cardinality(ch) = 0 or not ch <@ array['home', 'email', 'whatsapp'] then
    raise exception 'pick at least one way to send it';
  end if;
  if not exists (select from internal.message_audience(t, coalesce(p_audience, '{}'))) then
    raise exception 'this message reaches no family';
  end if;
  insert into parent_message (tenant_id, title, body, link, channels, audience, created_by, file_name, file_mime, file_body)
  values (t, btrim(p_title), btrim(p_body), nullif(btrim(coalesce(p_link, '')), ''), ch, coalesce(p_audience, '{}'), me.staff_id,
          case when p_file_body is not null then left(btrim(p_file_name), 120) end,
          case when p_file_body is not null then p_file_mime end, p_file_body)
  returning parent_message.id into new_id;
  return new_id;
end $$;

-- An Owner approves a tested draft: it goes on the Home page (if asked) and every parent it reaches with an address for a
-- way gets a queued row the engine sends. Refused: not an Owner, not tested, WhatsApp not yet approved by Meta, not a draft.
create or replace function public.message_approve(p_message uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; m parent_message%rowtype; queued integer; nid uuid;
begin
  me := internal.message_writer();
  if not ('owner' = any (internal.my_roles())) then
    raise exception 'only an Owner approves a message to parents';
  end if;
  select * into m from parent_message where id = p_message and tenant_id = (select s.tenant_id from internal.resolve_staff() s) for update;
  if m.id is null then
    raise exception 'no such message';
  end if;
  if m.state <> 'draft' then
    raise exception 'this message was already approved or stopped';
  end if;
  if m.tested_at is null then
    raise exception 'send a test first';
  end if;
  if 'whatsapp' = any (m.channels) and m.template_state is distinct from 'approved' then
    raise exception 'WhatsApp has not approved this message yet';
  end if;
  insert into parent_message_send (tenant_id, message_id, family_id, parent_id, channel)
  select m.tenant_id, m.id, a.family_id, a.parent_id, w.channel
  from internal.message_audience(m.tenant_id, m.audience) a
  cross join lateral (values ('email', a.has_email), ('whatsapp', a.has_phone)) as w (channel, has)
  where w.has and w.channel = any (m.channels)
  on conflict do nothing;
  get diagnostics queued = row_count;
  if (select count(*) from parent_message_send s where s.message_id = m.id and s.channel = 'whatsapp') > internal.whatsapp_left(m.tenant_id) then
    raise exception 'this would start more WhatsApp chats than are left today: send to fewer families, or wait';
  end if;
  if 'home' = any (m.channels) then
    insert into school_notice (tenant_id, title, body, on_date, until_date, grades, published_by)
    values (m.tenant_id, left(m.title, 80), left(m.body || coalesce(E'\n' || m.link, ''), 600), null, null,
            nullif(array(select jsonb_array_elements_text(m.audience -> 'grades')), '{}'), me.staff_id)
    returning id into nid;
  end if;
  update parent_message set approved_at = now(), approved_by = me.staff_id, notice_id = nid,
         state = case when queued > 0 then 'sending' else 'sent' end
   where id = m.id;
  return queued;
end $$;

-- Stops a message: whatever is still queued is not sent. A draft stopped is simply never sent.
create or replace function public.message_stop(p_message uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; m parent_message%rowtype; n integer;
begin
  me := internal.message_writer();
  select * into m from parent_message where id = p_message and tenant_id = (select s.tenant_id from internal.resolve_staff() s) for update;
  if m.id is null then
    raise exception 'no such message';
  end if;
  if m.state not in ('draft', 'sending') then
    raise exception 'this message was already sent or stopped';
  end if;
  update parent_message_send set state = 'stopped', updated_at = now() where message_id = m.id and state = 'queued';
  get diagnostics n = row_count;
  update parent_message set state = 'stopped' where id = m.id;
  return n;
end $$;

-- ------------------------------------------------------------------ grants and access
revoke all on function internal.parent_message_guard(), internal.message_audience(uuid, jsonb), internal.message_writer(),
  internal.whatsapp_left(uuid)
  from public;
revoke all on function public.message_reach(jsonb), public.message_draft(text, text, text, text[], jsonb, text, text, bytea),
  public.message_approve(uuid), public.message_stop(uuid) from public;
alter table parent_message enable row level security;
alter table parent_message_send enable row level security;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on parent_message, parent_message_send to app_web;
    drop policy if exists parent_message_web on parent_message;
    create policy parent_message_web on parent_message for select to app_web using (true);
    drop policy if exists parent_message_send_web on parent_message_send;
    create policy parent_message_send_web on parent_message_send for select to app_web using (true);
    grant execute on function public.message_reach(jsonb), public.message_draft(text, text, text, text[], jsonb, text, text, bytea),
      public.message_approve(uuid), public.message_stop(uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, update on parent_message, parent_message_send to app_engine;
    drop policy if exists parent_message_engine on parent_message;
    create policy parent_message_engine on parent_message for all to app_engine using (true) with check (true);
    drop policy if exists parent_message_send_engine on parent_message_send;
    create policy parent_message_send_engine on parent_message_send for all to app_engine using (true) with check (true);
  end if;
end $$;

-- A message holds the school's own words and file, and who wrote, tested and approved it; a send row holds a family,
-- a parent id, a way and a state: no name, no address (the engine reads the address from pii.parent at send time).
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'parent_message', null, null, null, 'school_wide', 'a message the school writes to parents (title, words, link, file), its audience filters, Meta template state and who tested and approved it: no parent name or address; the site writes it only through message_draft, message_approve and message_stop'),
  ('public', 'parent_message_send', null, null, null, 'school_wide', 'one row per parent and way (email or WhatsApp) of a message: family id, parent id, state, a short error, the time; no name, no address; the site cannot write it, message_approve makes the rows and only the engine moves them')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
