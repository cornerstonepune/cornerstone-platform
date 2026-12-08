-- The office hands a parent their sign-in link for the pilot (ADR 0175, #1232): 48 hours, once.
--
--   * `parent_wa_link.made_by` names the office member who made the link; null means the bot made it (its links stay 10
--     minutes, set by the engine). A bot link still ends within 10 minutes; one the office made may last up to 48 hours (the longest any link may).
--   * `pii.office_wa_link(tenant, parent, token_hash, actor)` makes one link: only for a parent of that school with a
--     phone that `pii.parent_by_phone` still gives back to them (the rule `pii.open_wa_link` spends by). The hash only:
--     the token is made in the website, shown once and kept nowhere. Spending is unchanged (`pii.open_wa_link`).
--   * A new office link first closes that parent's older unused office links; a changed phone closes every open link of
--     that parent (trigger). made_by is never blank, and app_engine may insert links only without it (a column grant).
-- Written to run twice.

alter table parent_wa_link add column if not exists made_by text;
alter table parent_wa_link drop constraint if exists parent_wa_link_check;
alter table parent_wa_link add constraint parent_wa_link_check check (
  expires_at <= created_at + case when made_by is null then interval '10 minutes' else interval '48 hours' end
  and (made_by is null or made_by <> '')
);

create or replace function pii.office_wa_link(p_tenant uuid, p_parent uuid, p_token_hash text, p_actor text) returns void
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
  -- one live office link a parent: the older unused ones close (two presses at once wait for each other)
  perform pg_advisory_xact_lock(hashtext('office_wa_link:' || p_parent::text));
  update public.parent_wa_link set used_at = now()
  where tenant_id = p_tenant and parent_id = p_parent and made_by is not null and used_at is null and expires_at > now();
  insert into public.parent_wa_link (tenant_id, parent_id, token_hash, expires_at, made_by)
  values (p_tenant, p_parent, p_token_hash, now() + interval '48 hours', p_actor);
end $$;

revoke all on function pii.office_wa_link(uuid, uuid, text, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.office_wa_link(uuid, uuid, text, text) to app_web;
  end if;
end $$;

-- only the door names a maker: the bot (app_engine) inserts only the columns its own links use
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    revoke insert, update, delete on parent_wa_link from app_engine;
    grant insert (tenant_id, parent_id, token_hash, expires_at) on parent_wa_link to app_engine;
  end if;
end $$;

-- a changed phone closes every open link of that parent (a link sent to a wrong number stops working)
create or replace function internal.close_links_on_phone_change() returns trigger
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
begin
  -- a number taken away needs no closing: the links open nothing without one (and stay unspent, ADR 0164)
  if new.phone is not null and new.phone is distinct from old.phone then
    update public.parent_wa_link set used_at = now()
    where tenant_id = new.tenant_id and parent_id = new.parent_id and used_at is null and expires_at > now();
  end if;
  return null;
end $$;
revoke all on function internal.close_links_on_phone_change() from public;
drop trigger if exists parent_phone_closes_links on pii.parent;
create trigger parent_phone_closes_links after update of phone on pii.parent
  for each row execute function internal.close_links_on_phone_change();

update access_table set reason = 'a one-time WhatsApp sign-in link: its token''s hash, its parent, when it ends and was used, who made it (null: the bot); no phone. The website spends one only through pii.open_wa_link and the office makes one only through pii.office_wa_link'
where schema_name = 'public' and table_name = 'parent_wa_link';

select internal.apply_conventions();
