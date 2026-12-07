-- The press page names the number a WhatsApp sign-in link is for (ADR 0164 item 7: signing in from someone else's link).
--
-- Anyone can forward a parent their own valid link; pressing it would sign the parent in as the sender's family. Before
-- the press, `/login/parent` now says which number the link is for, by its last four digits, read through one door:
-- `pii.wa_link_number_end(token_hash)` → the last four digits of the link's parent's phone today, only while the link is
-- unused and unexpired and that phone still gives this parent back (the same rule `pii.open_wa_link` spends by). It
-- spends nothing and logs nothing: four digits name nobody. Written to run twice.

create or replace function pii.wa_link_number_end(p_token_hash text) returns text
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select right(pp.phone, 4)
  from public.parent_wa_link w
  join pii.parent pp on pp.tenant_id = w.tenant_id and pp.parent_id = w.parent_id and pp.phone is not null
  where w.token_hash = p_token_hash and w.used_at is null and w.expires_at > now()
    and pii.parent_by_phone(w.tenant_id, pp.phone) = w.parent_id
$$;

revoke all on function pii.wa_link_number_end(text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.wa_link_number_end(text) to app_web;
  end if;
end $$;
