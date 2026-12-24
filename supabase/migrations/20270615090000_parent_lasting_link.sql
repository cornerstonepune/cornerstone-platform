-- One lasting link per parent (ADR 0298; Nimish, 24 Dec 2026: "why does this link need to expire ... ideally a parent link should be
-- proper, with an address that identifies them").
--
--   * A lasting link is a row of `parent_wa_link` with no end (`expires_at` null), always with the office member who made it. Its first
--     opening is `first_opened_at`; `used_at` is when it was closed (the office cancelled it, or the parent's phone changed). `sent_at`
--     is the last time the office took it to send. The old links (10 minutes, 48 hours, once) work as they did: `pii.open_wa_link` needs
--     an end that has not passed, so it never opens a lasting one.
--   * The first phone opens it. Another phone asks (`ask_*`, one ask at a time, 15 minutes): the parent sends a six-digit code from the
--     WhatsApp number on record, and only then does the browser that asked open it.
--   * `pii.office_page_link`, `pii.close_page_links`: the office makes (or takes again) and cancels. `pii.page_link`,
--     `pii.open_page_link`, `pii.ask_page_link`: the sign-in page. `pii.confirm_page_link`: the engine, for a WhatsApp message.
--     Only hashes are kept, of the link and of the asking browser's secret.
-- Written to run twice.

alter table parent_wa_link alter column expires_at drop not null;
alter table parent_wa_link add column if not exists first_opened_at timestamptz;
alter table parent_wa_link add column if not exists sent_at timestamptz;
alter table parent_wa_link add column if not exists closed_by text;
alter table parent_wa_link add column if not exists ask_code text;
alter table parent_wa_link add column if not exists ask_hash text;
alter table parent_wa_link add column if not exists ask_until timestamptz;
alter table parent_wa_link add column if not exists ask_ok boolean not null default false;
alter table parent_wa_link drop constraint if exists parent_wa_link_lasting_check;
alter table parent_wa_link add constraint parent_wa_link_lasting_check check (expires_at is not null or made_by is not null);

-- The office's link for this parent: the one row for this hash, made the first time and stamped each time it is taken to send.
create or replace function pii.office_page_link(p_tenant uuid, p_parent uuid, p_token_hash text, p_actor text) returns void
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
begin
  if coalesce(p_actor, '') = '' or coalesce(p_token_hash, '') = '' then
    raise exception 'a sign-in link names who made it and holds its token''s hash';
  end if;
  if not exists (
    select 1 from pii.parent pp
    where pp.tenant_id = p_tenant and pp.parent_id = p_parent and pp.phone is not null
      and pii.parent_by_phone(p_tenant, pp.phone) = p_parent
  ) then
    raise exception 'this parent has no number the school can send a link to';
  end if;
  insert into public.parent_wa_link as w (tenant_id, parent_id, token_hash, expires_at, made_by, sent_at)
  values (p_tenant, p_parent, p_token_hash, null, p_actor, now())
  on conflict (token_hash) do update set sent_at = now()
  where w.parent_id = excluded.parent_id and w.expires_at is null and w.used_at is null;
  if not found then
    raise exception 'this link was cancelled';
  end if;
end $$;

-- The office cancels every link this parent holds, lasting or not → how many. Every phone signed in by a lasting link is signed out
-- with it: the site asks on each page whether the session's link still stands.
create or replace function pii.close_page_links(p_tenant uuid, p_parent uuid, p_actor text) returns integer
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
declare n integer;
begin
  if coalesce(p_actor, '') = '' then
    raise exception 'a cancelled link names who cancelled it';
  end if;
  update public.parent_wa_link set used_at = now(), closed_by = p_actor
  where tenant_id = p_tenant and parent_id = p_parent and used_at is null and (expires_at is null or expires_at > now());
  get diagnostics n = row_count;
  return n;
end $$;

-- Who a lasting link is for, read without opening it: the parent, the last four digits, whether a phone has opened it. No row once it is
-- closed, or while the parent has no number that gives them back.
create or replace function pii.page_link(p_token_hash text) returns table (parent_id uuid, number_end text, opened boolean)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select w.parent_id, right(pp.phone, 4), w.first_opened_at is not null
  from public.parent_wa_link w
  join pii.parent pp on pp.tenant_id = w.tenant_id and pp.parent_id = w.parent_id and pp.phone is not null
  where w.token_hash = p_token_hash and w.expires_at is null and w.used_at is null
    and pii.parent_by_phone(w.tenant_id, pp.phone) = w.parent_id
$$;

-- Opens a lasting link, in one statement: for the first phone, or for the browser whose ask the parent's WhatsApp has confirmed (that ask
-- is then spent). No row otherwise, and nothing changes.
create or replace function pii.open_page_link(p_token_hash text, p_ask_hash text) returns table (link_id uuid, parent_id uuid, phone text)
language sql volatile security definer set search_path = pii, public, pg_temp as $$
  update public.parent_wa_link w
  set first_opened_at = coalesce(w.first_opened_at, now()), ask_code = null, ask_hash = null, ask_until = null, ask_ok = false
  from pii.parent pp
  where w.token_hash = p_token_hash and w.expires_at is null and w.used_at is null
    and (w.first_opened_at is null or (w.ask_ok and w.ask_hash = p_ask_hash and w.ask_until > now()))
    and pp.tenant_id = w.tenant_id and pp.parent_id = w.parent_id and pp.phone is not null
    and pii.parent_by_phone(w.tenant_id, pp.phone) = w.parent_id
  returning w.id, w.parent_id, pp.phone
$$;

-- Another phone asks to open an opened link: 15 minutes for the code to come from the parent's WhatsApp. A newer ask takes an older one's
-- place, but never one the parent has already confirmed → whether it was written down.
create or replace function pii.ask_page_link(p_token_hash text, p_ask_hash text, p_code text) returns boolean
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
begin
  if p_code !~ '^[0-9]{6}$' or coalesce(p_ask_hash, '') = '' then
    raise exception 'an ask holds a six-digit code and its browser''s hash';
  end if;
  update public.parent_wa_link
  set ask_code = p_code, ask_hash = p_ask_hash, ask_until = now() + interval '15 minutes', ask_ok = false
  where token_hash = p_token_hash and expires_at is null and used_at is null and first_opened_at is not null
    and not (ask_ok and ask_until > now());
  return found;
end $$;

-- Whether this browser's ask is confirmed, for the page that waits.
create or replace function pii.page_link_confirmed(p_token_hash text, p_ask_hash text) returns boolean
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select exists (
    select 1 from public.parent_wa_link
    where token_hash = p_token_hash and expires_at is null and used_at is null and ask_ok and ask_hash = p_ask_hash and ask_until > now())
$$;

-- A WhatsApp message with a code came from this number: the ask of that number's own parent, with that code, is confirmed → whether there
-- was one. A code sent from any other number confirms nothing.
create or replace function pii.confirm_page_link(p_tenant uuid, p_phone text, p_code text) returns boolean
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
begin
  update public.parent_wa_link set ask_ok = true
  where tenant_id = p_tenant and parent_id = pii.parent_by_phone(p_tenant, p_phone) and ask_code = p_code
    and expires_at is null and used_at is null and ask_until > now();
  return found;
end $$;

-- a changed phone closes every open link of that parent, the lasting one too
create or replace function internal.close_links_on_phone_change() returns trigger
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
begin
  -- a number taken away needs no closing: the links open nothing without one (and stay unspent, ADR 0164)
  if new.phone is not null and new.phone is distinct from old.phone then
    update public.parent_wa_link set used_at = now()
    where tenant_id = new.tenant_id and parent_id = new.parent_id and used_at is null and (expires_at is null or expires_at > now());
  end if;
  return null;
end $$;

do $$
declare f text;
begin
  foreach f in array array['pii.office_page_link(uuid, uuid, text, text)', 'pii.close_page_links(uuid, uuid, text)', 'pii.page_link(text)',
                           'pii.open_page_link(text, text)', 'pii.ask_page_link(text, text, text)', 'pii.page_link_confirmed(text, text)',
                           'pii.confirm_page_link(uuid, text, text)'] loop
    execute 'revoke all on function ' || f || ' from public';
    if f not like 'pii.confirm%' and exists (select from pg_roles where rolname = 'app_web') then
      execute 'grant execute on function ' || f || ' to app_web';
    end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_engine') then
    execute 'grant execute on function pii.confirm_page_link(uuid, text, text) to app_engine';
  end if;
end $$;

-- the school's own WhatsApp number, which a parent's second phone sends its code to
insert into config (tenant_id, key, value, description)
select t.id, 'parent.whatsapp_number', '"919156378364"'::jsonb,
       'The school''s WhatsApp number for parents, digits with the country code (ADR 0298): a second phone''s code is sent to it.'
from tenant t
on conflict (tenant_id, key) do nothing;

-- the daycare message said the link opens once; it does not any more
update config set value = replace(value::text, 'The link is only for you, opens once and lasts 48 hours.',
                                  'The link is only for you and does not run out, so please don''t forward it.')::jsonb, updated_at = now()
where key = 'care.invite' and value::text like '%opens once and lasts 48 hours.%';

update access_table set reason = 'a parent''s WhatsApp sign-in link: its token''s hash, its parent, who made it and when it was sent, opened and closed; a one-time one ends, a lasting one does not; a second phone''s ask by its code and hash; no phone number. Opened, made and closed only through the pii doors'
where schema_name = 'public' and table_name = 'parent_wa_link';

select internal.apply_conventions();
