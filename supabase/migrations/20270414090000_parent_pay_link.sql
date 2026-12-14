-- A family pays from a link, straight to the school's bank (ADR 0227).
--
--   * `parent_pay_link`: a pay link the office sent one parent: the token's sha-256 only, who made it, when it ends
--     (at most 14 days after it was made). Opened any number of times until then. No phone (ADR 0164 item 8).
--   * `pii.office_pay_link(tenant, parent, token_hash, actor)`: makes one, only while config `fees.pay_link.on` is
--     true, only for a parent whose phone `pii.parent_by_phone` still gives back to them; the parent's older live pay
--     links close first. `pii.pay_link_parent(token_hash)` → the link's parent while the switch is on, the link has not
--     ended and the phone still gives back that parent; else null. A changed phone closes the parent's pay links.
--   * `pii.parent_pay` gains `family_ref`: 'CS-' and the first six hex digits of the family id, upper case (ADR 0227
--     item 2). Computed, never stored.
--   * Config `fees.pay_link` = {"on": false, "days": 14}: off until Nimish turns it on.
-- ADDITIVE ONLY: one new table, functions, one config row. Written to run twice.

create table if not exists parent_pay_link (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  parent_id  uuid not null references parent(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),   -- sha-256 of the token, never the token
  made_by    text not null check (btrim(made_by) <> ''),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at <= created_at + interval '14 days')
);
create index if not exists parent_pay_link_parent_idx on parent_pay_link (parent_id);

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'parent_pay_link', null, null, null, 'school_wide',
   'a pay link the office sent a parent: its token''s hash, its parent, who made it, when it ends; no phone. The engine makes one only through pii.office_pay_link and the website opens one only through pii.pay_link_parent')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

-- the switch: off for every school until Nimish turns it on (supabase/seed/config.json says the same for a new database)
insert into config (tenant_id, key, value, description)
select t.id, 'fees.pay_link', '{"on": false, "days": 14}'::jsonb,
       'Pay links in fee reminders (ADR 0227): while "on" is false no link can be made or opened. "days": how long a link lasts (at most 14).'
from tenant t
on conflict (tenant_id, key) do nothing;

create or replace function internal.pay_link_on(p_tenant uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- only a JSON true turns it on; anything else (a string, a number, no row) is off, never an error
  select coalesce((select jsonb_typeof(c.value->'on') = 'boolean' and (c.value->'on')::boolean
                   from config c where c.tenant_id = p_tenant and c.key = 'fees.pay_link'), false)
$$;
revoke all on function internal.pay_link_on(uuid) from public;

create or replace function pii.office_pay_link(p_tenant uuid, p_parent uuid, p_token_hash text, p_actor text) returns timestamptz
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
declare days int; ends timestamptz;
begin
  if btrim(coalesce(p_actor, '')) = '' or coalesce(p_token_hash, '') = '' then
    raise exception 'a pay link names who made it and holds its token''s hash';
  end if;
  if not internal.pay_link_on(p_tenant) then
    raise exception 'pay links are switched off' using errcode = '42501';
  end if;
  if not exists (
    select 1 from pii.parent pp
    where pp.tenant_id = p_tenant and pp.parent_id = p_parent and pp.phone is not null
      and pii.parent_by_phone(p_tenant, pp.phone) = p_parent
  ) then
    raise exception 'this parent has no number the school can send a link to';
  end if;
  select least(greatest(case when jsonb_typeof(c.value->'days') = 'number' then floor((c.value->>'days')::numeric)::int end, 1), 14) into days
  from public.config c where c.tenant_id = p_tenant and c.key = 'fees.pay_link';
  ends := now() + make_interval(days => coalesce(days, 14));
  -- one live pay link a parent: the older ones end now (two presses at once wait for each other)
  perform pg_advisory_xact_lock(hashtext('office_pay_link:' || p_parent::text));
  update public.parent_pay_link set expires_at = now(), updated_at = now()
  where tenant_id = p_tenant and parent_id = p_parent and expires_at > now();
  insert into public.parent_pay_link (tenant_id, parent_id, token_hash, made_by, expires_at)
  values (p_tenant, p_parent, p_token_hash, btrim(p_actor), ends);
  return ends;
end $$;

create or replace function pii.pay_link_parent(p_token_hash text) returns uuid
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select l.parent_id from public.parent_pay_link l
  join pii.parent pp on pp.tenant_id = l.tenant_id and pp.parent_id = l.parent_id
  where l.token_hash = p_token_hash and l.expires_at > now() and internal.pay_link_on(l.tenant_id)
    and pp.phone is not null and pii.parent_by_phone(l.tenant_id, pp.phone) = l.parent_id
$$;

revoke all on function pii.office_pay_link(uuid, uuid, text, text) from public;
revoke all on function pii.pay_link_parent(text) from public;
do $$ begin
  -- the engine makes a link (inside the reminder it writes); the website only opens one. Both may read the rows, as
  -- every public table (a hash of a 256-bit token gives nothing back), and neither writes them except through these doors.
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.pay_link_parent(text) to app_web;
    revoke execute on function pii.office_pay_link(uuid, uuid, text, text) from app_web;
    revoke all on parent_pay_link from app_web;
    grant select on parent_pay_link to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on parent_pay_link from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on parent_pay_link from authenticated;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.office_pay_link(uuid, uuid, text, text) to app_engine;
    revoke all on parent_pay_link from app_engine;
    grant select on parent_pay_link to app_engine;
  end if;
end $$;

-- a changed phone closes the parent's pay links (a link sent to a wrong number stops working), as it closes sign-in links
create or replace function internal.close_pay_links_on_phone_change() returns trigger
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
begin
  if new.phone is distinct from old.phone then
    update public.parent_pay_link set expires_at = now(), updated_at = now()
    where tenant_id = new.tenant_id and parent_id = new.parent_id and expires_at > now();
  end if;
  return null;
end $$;
revoke all on function internal.close_pay_links_on_phone_change() from public;
drop trigger if exists parent_phone_closes_pay_links on pii.parent;
create trigger parent_phone_closes_pay_links after update of phone on pii.parent
  for each row execute function internal.close_pay_links_on_phone_change();

-- the parent's Pay page door (migration 20270306100000) gains the family's reference; nothing else changes
create or replace function pii.parent_pay(p_parent uuid) returns jsonb
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), paid as (
    select coalesce((select a.paid from public.fee_account a, me where a.family_id = me.family_id), 0) as total
  ), counted as (
           -- a benefit (negative line) counts first, so the lines shown always add up to due_now (uuid order never decides)
    select c.id, c.kind, c.service, c.label, c.child_id, c.due_on, c.created_at, c.amount,
           sum(c.amount) over (order by (c.amount < 0) desc, c.due_on, c.created_at, c.id) as running
    from public.fee_charge c, me
    where c.family_id = me.family_id and c.due_on <= me.today
      and c.reverses is null and not exists (select 1 from public.fee_charge y where y.reverses = c.id)
  ), owing as (
    select k.*, least(k.amount, k.running - (select total from paid))::numeric(12, 2) as left_to_pay from counted k
  )
  select jsonb_build_object(
    'pay_to', (select cf.value from public.config cf, me where cf.tenant_id = me.tenant_id and cf.key = 'fees.pay_to'),
    'family_ref', (select 'CS-' || upper(left(replace(me.family_id::text, '-', ''), 6)) from me),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'charge_id', o.id,
               'service', case when o.kind = 'service' then o.service else 'school' end,
               'label', o.label,
               'child_first_name', pc.first_name,
               'due_on', o.due_on,
               'amount', o.left_to_pay,
               'state', case when exists (select 1 from pii.payment_claim cl, me
                                          where cl.family_id = me.family_id and cl.status = 'submitted')
                             then 'checking' else 'not_paid' end)
             order by o.due_on, o.created_at, o.id)
      from owing o left join pii.child pc on pc.child_id = o.child_id
      where o.amount > 0 and o.left_to_pay > 0), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cl.id, 'amount', cl.amount, 'paid_on', cl.paid_on, 'reference', cl.reference,
               'status', cl.status, 'reason', cl.reason, 'created_at', cl.created_at)
             order by cl.created_at desc, cl.id)
      from pii.payment_claim cl, me where cl.family_id = me.family_id), '[]'::jsonb))
  from me
$$;

select internal.apply_conventions();
