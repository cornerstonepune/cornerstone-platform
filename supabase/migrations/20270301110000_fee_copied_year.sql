-- 2026-27 balances enter the fee account as what is still owed (ADR 0158); transport is a service charge (ADR 0157,
-- the one item Nimish agreed on 7 Dec 2026: fee_charge kind 'service').
--
-- * `fee_plan.rules`: 'computed' (the plan's rows make the charges: 2027-28 on) or 'copied' (the charges are amounts
--   copied from the office's sheet; no rule check applies). Every existing plan is 'computed'.
-- * A 'copied' plan for 2026-27 (June 2026 to May 2027) for every school that has a fee plan: it has no bands,
--   instalments or one-time rows, its percents and amounts are 0, so nothing can be computed from it.
-- * `fee_charge.kind` may be 'service' (daycare, after-school or transport), with `service` saying which. A service
--   line is a child's and is owed (amount > 0). plan_id stays NOT NULL: a 2026-27 transport line sits in the 2026-27 plan.
--
-- Adds a column with a default, widens one check and adds two; changes no row already there.

alter table fee_plan add column if not exists rules text not null default 'computed';
alter table fee_plan drop constraint if exists fee_plan_rules_check;
alter table fee_plan add constraint fee_plan_rules_check check (rules in ('computed', 'copied'));

alter table fee_charge add column if not exists service text;
alter table fee_charge drop constraint if exists fee_charge_service_check;
alter table fee_charge add constraint fee_charge_service_check
  check (service is null or service in ('daycare', 'after_school', 'transport'));
alter table fee_charge drop constraint if exists fee_charge_kind_check;
alter table fee_charge add constraint fee_charge_kind_check
  check (kind in ('instalment', 'one_time', 'late_fee', 'benefit', 'reversal', 'service'));
alter table fee_charge drop constraint if exists fee_charge_service_kind_check;
alter table fee_charge add constraint fee_charge_service_kind_check
  check ((kind = 'service') = (service is not null) and (kind <> 'service' or (child_id is not null and amount > 0)));

-- * `fee_check`: a child's lines in a plan that the office must check before the family is reminded (ADR 0158 item 8:
--   the sheet's red marks and its Pending disagree). Open while `settled_at` is null; one open check per plan and
--   child. Settled once, by a person, with a note (what they checked or corrected); never deleted. A correction itself
--   is a reversal plus a new charge (fee_charge stays append-only); settling the check is what releases the reminder.
create table if not exists fee_check (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  plan_id     uuid not null references fee_plan(id),
  family_id   uuid not null references family(id),
  child_id    uuid not null references child(id),
  reason      text not null check (btrim(reason) <> ''),  -- fixed words, amounts and sheet row only: never the sheet's own notes
  raised_by   text not null check (btrim(raised_by) <> ''),
  raised_at   timestamptz not null default now(),
  settled_at  timestamptz,
  settled_by  text,
  settle_note text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((settled_at is null) = (settled_by is null)),
  check ((settled_at is null) = (settle_note is null)),
  check (settled_by is null or btrim(settled_by) <> ''),
  check (settle_note is null or btrim(settle_note) <> '')
);
create unique index if not exists fee_check_open_once on fee_check (plan_id, child_id) where settled_at is null;
create index if not exists fee_check_family_idx on fee_check (family_id);

-- the one change a check allows: settling it, once; nothing else moves and nothing is deleted
create or replace function internal.fee_check_settle_once() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a fee check is never deleted';
  end if;
  if old.settled_at is not null or new.settled_at is null
     or (new.id, new.tenant_id, new.plan_id, new.family_id, new.child_id, new.reason, new.raised_by, new.raised_at)
        is distinct from
        (old.id, old.tenant_id, old.plan_id, old.family_id, old.child_id, old.reason, old.raised_by, old.raised_at) then
    raise exception 'a fee check is only settled, once';
  end if;
  return new;
end $$;
drop trigger if exists fee_check_settle_once on fee_check;
create trigger fee_check_settle_once before update or delete on fee_check
  for each row execute function internal.fee_check_settle_once();

insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                      late_fee_per_day, referral_amount, switching_months, match_days, rules)
select distinct p.tenant_id, '2026-27', date '2026-06-01', date '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied'
from fee_plan p
on conflict (tenant_id, year_label) do nothing;

-- A correction (ADR 0158 item 8), the one rule the fee desk and the engine both call: the live charge is reversed
-- (its exact opposite, note = why) and the same line is charged again at the new amount, in one statement's
-- transaction. Refused: a charge not of this school and family, one already reversed or itself a reversal, a benefit,
-- a one-time fee (charged once, ever: reverse it instead), an amount not above 0, an empty note. → the new line's id.
create or replace function fee_correct_charge(p_tenant uuid, p_family uuid, p_charge uuid, p_amount numeric,
                                              p_note text, p_actor text) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare o fee_charge; n uuid;
begin
  if btrim(coalesce(p_note, '')) = '' then
    raise exception 'a correction says why';
  end if;
  -- no row lock: the services may not update fee_charge, and `reverses` is unique, so a second correction of the
  -- same line fails on its reversal and the whole call rolls back
  select * into o from fee_charge where id = p_charge and tenant_id = p_tenant and family_id = p_family;
  if o.id is null or o.kind in ('reversal', 'benefit', 'one_time')
     or exists (select 1 from fee_charge r where r.reverses = o.id) then
    raise exception 'only a live instalment, late fee or service line is corrected';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'a corrected amount is above 0';
  end if;
  insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note, recorded_by)
  values (o.tenant_id, o.plan_id, o.family_id, o.child_id, 'reversal', 'Reversal: ' || o.label, -o.amount, o.due_on, o.id,
          p_note, p_actor);
  insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, service, label, amount, due_on,
                          note, recorded_by)
  values (o.tenant_id, o.plan_id, o.family_id, o.child_id, o.kind, o.instalment_seq, o.service, o.label, p_amount,
          o.due_on, p_note, p_actor)
  returning id into n;
  return n;
end $$;
revoke execute on function fee_correct_charge(uuid, uuid, uuid, numeric, text, text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function fee_correct_charge(uuid, uuid, uuid, numeric, text, text) to app_engine;
    grant select, insert on fee_check to app_engine;
    grant update (settled_at, settled_by, settle_note) on fee_check to app_engine;
    -- the import finds a child by the name on the office's sheet, each find logged (ADR 0158 item 4)
    grant execute on function pii.find_children(uuid, text, text) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the office settles a check (the fee desk): three columns; it raises none
    grant select on fee_check to app_web;
    grant update (settled_at, settled_by, settle_note) on fee_check to app_web;
    grant execute on function fee_correct_charge(uuid, uuid, uuid, numeric, text, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'fee_check', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
