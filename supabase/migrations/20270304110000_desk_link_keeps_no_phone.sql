-- A WhatsApp sign-in link keeps no phone, and a request's chat belongs to the request's school (ADR 0164 items 8, 9).
--
--   * `parent_wa_link.phone` (a parent's number, outside `pii`) is dropped. A sha-256 of a ten-digit number would be
--     reversed by trying every number, so it is not kept hashed either. A link is opened through one door,
--     `pii.open_wa_link(token_hash)`: in ONE statement it spends the link (unused, unexpired) only when its parent still
--     has a phone that `pii.parent_by_phone` gives back to them, and returns that parent and phone. The website no longer
--     marks a link used itself (its column grant is taken back); it reads the table as it reads every table. Links
--     live ten minutes and sending to parents is off, so no link in use is lost.
--   * `parent_request_chat (request_id, tenant_id)` references `pii.parent_request (id, tenant_id)`.
-- Written to run twice.

create or replace function pii.open_wa_link(p_token_hash text) returns table (parent_id uuid, phone text)
language sql volatile security definer set search_path = pii, public, pg_temp as $$
  update public.parent_wa_link w set used_at = now()
  from pii.parent pp
  where w.token_hash = p_token_hash and w.used_at is null and w.expires_at > now()
    and pp.tenant_id = w.tenant_id and pp.parent_id = w.parent_id and pp.phone is not null
    and pii.parent_by_phone(w.tenant_id, pp.phone) = w.parent_id
  returning w.parent_id, pp.phone
$$;

alter table parent_wa_link drop column if exists phone;

revoke all on function pii.open_wa_link(text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    revoke update on parent_wa_link from app_web;
    grant execute on function pii.open_wa_link(text) to app_web;
  end if;
end $$;

update access_table set reason = 'a one-time WhatsApp sign-in link: its token''s hash, its parent, when it ends and was used; no phone. The website spends one only through pii.open_wa_link'
where schema_name = 'public' and table_name = 'parent_wa_link';

do $$ begin
  if not exists (select from pg_constraint where conname = 'parent_request_id_tenant_key') then
    alter table pii.parent_request add constraint parent_request_id_tenant_key unique (id, tenant_id);
  end if;
  if not exists (select from pg_constraint where conname = 'parent_request_chat_request_tenant_fkey') then
    alter table parent_request_chat add constraint parent_request_chat_request_tenant_fkey
      foreign key (request_id, tenant_id) references pii.parent_request (id, tenant_id) on delete cascade;
  end if;
end $$;

select internal.apply_conventions();
