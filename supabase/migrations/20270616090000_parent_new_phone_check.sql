-- A parent's page asks a new phone for one WhatsApp message (ADR 0299; Nimish, 24 Dec 2026: "Parent messages us first").
--
--   * A lasting link (ADR 0298) opens on its first phone. Another phone asks (`ask_*`, one ask at a time, 15 minutes): the parent sends a
--     six-digit code from the WhatsApp number on record, and only then does the browser that asked open it. Phones already signed in stay so.
--   * The check is on while the config `parent.whatsapp_number` holds a number. It starts empty: off, and the link alone opens the page.
-- `pii.ask_page_link`, `pii.page_link_confirmed`: the sign-in page. `pii.confirm_page_link`: the engine, for a WhatsApp message. Only hashes
-- are kept, of the link and of the asking browser's secret. Written to run twice; the site before this one keeps working with it.

alter table parent_wa_link add column if not exists ask_code text;
alter table parent_wa_link add column if not exists ask_hash text;
alter table parent_wa_link add column if not exists ask_until timestamptz;
alter table parent_wa_link add column if not exists ask_ok boolean not null default false;

-- the school's own WhatsApp number, which a new phone's message goes to; empty = the check is off
insert into config (tenant_id, key, value, description)
select t.id, 'parent.whatsapp_number', '""'::jsonb,
       'The school''s WhatsApp number for parents, digits with the country code (ADR 0299): a parent''s new phone sends its code to it. Empty: new phones are not checked.'
from tenant t
on conflict (tenant_id, key) do nothing;

-- Whether this school checks a parent's new phone.
create or replace function internal.new_phone_check(p_tenant uuid) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.config where tenant_id = p_tenant and key = 'parent.whatsapp_number' and value #>> '{}' ~ '^[0-9]{11,15}$')
$$;

-- Who a lasting link is for, read without opening it: the parent, the last four digits, whether this phone is
-- checked first (another one has opened it, and the check is on). No row once it is
-- closed, or while the parent has no number that gives them back.
drop function if exists pii.page_link(text);
create function pii.page_link(p_token_hash text) returns table (parent_id uuid, number_end text, checked boolean)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select w.parent_id, right(pp.phone, 4), w.first_opened_at is not null and internal.new_phone_check(w.tenant_id)
  from public.parent_wa_link w
  join pii.parent pp on pp.tenant_id = w.tenant_id and pp.parent_id = w.parent_id and pp.phone is not null
  where w.token_hash = p_token_hash and w.expires_at is null and w.used_at is null
    and pii.parent_by_phone(w.tenant_id, pp.phone) = w.parent_id
$$;

-- Opens a lasting link, in one statement: for the first phone, for any while the check is off, or for the browser whose ask the parent's WhatsApp has confirmed (that ask
-- is then spent). No row otherwise, and nothing changes.
drop function if exists pii.open_page_link(text);
create or replace function pii.open_page_link(p_token_hash text, p_ask_hash text default null) returns table (link_id uuid, parent_id uuid, phone text)
language sql volatile security definer set search_path = pii, public, pg_temp as $$
  update public.parent_wa_link w
  set first_opened_at = coalesce(w.first_opened_at, now()), ask_code = null, ask_hash = null, ask_until = null, ask_ok = false
  from pii.parent pp
  where w.token_hash = p_token_hash and w.expires_at is null and w.used_at is null
    and (w.first_opened_at is null or not internal.new_phone_check(w.tenant_id) or (w.ask_ok and w.ask_hash = p_ask_hash and w.ask_until > now()))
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

do $$
declare f text;
begin
  foreach f in array array['pii.page_link(text)', 'pii.open_page_link(text, text)', 'pii.ask_page_link(text, text, text)',
                           'pii.page_link_confirmed(text, text)', 'pii.confirm_page_link(uuid, text, text)'] loop
    execute 'revoke all on function ' || f || ' from public';
    if f not like 'pii.confirm%' and exists (select from pg_roles where rolname = 'app_web') then
      execute 'grant execute on function ' || f || ' to app_web';
    end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_engine') then
    execute 'grant execute on function pii.confirm_page_link(uuid, text, text) to app_engine';
  end if;
end $$;

update access_table set reason = 'a parent''s WhatsApp sign-in link: its token''s hash, its parent, who made it and when it was sent, opened and closed; a one-time one ends, a lasting one does not; a new phone''s ask by its code and hash; no phone number. Opened, made and closed only through the pii doors'
where schema_name = 'public' and table_name = 'parent_wa_link';

select internal.apply_conventions();
