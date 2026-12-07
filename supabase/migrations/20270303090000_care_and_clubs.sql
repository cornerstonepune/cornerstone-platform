-- Daycare bookings, after-school clubs and payment claims (ADR 0157, as amended by ADR 0159).
--
-- NEEDS 20270301110000_fee_copied_year.sql FIRST (PR 1126, branch t1123-fees-carry): it adds fee_charge.kind
-- 'service' and fee_charge.service, and the 2026-27 'copied' plan that a January 2027 daycare line sits in. This file
-- does not repeat any of it.
--
--   * `care_rate`: the daycare rate card as rows (Fee Structure 2027-28, "Day care"): rupees a month per daily hour,
--     by the child's age in whole months on the day before the 1st of the month, each row from a date. The office edits them on the portal.
--   * `care_booking`: one child, one calendar month, one version. A booking stands when it is sent; a change is a new
--     version that supersedes the last (status `booked` or `cancelled`). Each version stores its hours a day, the rate
--     row used and the month's fee, so a later rate never rewrites an earlier month. Never edited.
--   * `care_booking_slot`: a version's week: weekday, start, end, and the dates inside the month it covers (from the
--     start date, the 1st unless the child starts part-way through, to the month's end). Never edited.
--   * `club`, `club_session`, `club_place`: an after-school club (named `club` beside the curriculum's `activity`),
--     its weekly times, and a child in it month to month. Charging a club is a later ticket (its fee rule is open).
--   * `pii.payment_claim`: what a parent says they paid, with the screenshot's id in the private store (the file is
--     never in git or a log). It never moves a balance; the office's accept writes the `fee_payment`.
--   * `fee_charge` gains `care_booking_id`, `club_place_id` and `service_month`: a service line says what it is for.
--   * Settings (config rows, office-editable): `care.booking_window` (opens on the 1st, closes on the 25th of the
--     month before; opening hours; 15-minute steps), `care.late_fee_per_day` (Rs 100) and `fees.pay_to` (the
--     school's UPI and bank account, shown to parents). supabase/seed/config.json says the same for a new database.
--
-- The rules every door shares, in the database so the parent's page, the office's desk and the engine cannot differ:
--   * `care_book`: a month's fee = (the week's hours / 5) x the rate for the child's age (in whole months on the day
--     before the 1st, so a new rate applies from the month after the birthday month), halved when the booking starts
--     part-way through with 15 days or fewer left (start date included), rounded to the rupee once; holidays do not
--     change it. Daycare hours are the booked slots only: a club session is never counted. A new version reverses the live charge and charges the new fee.
--     A parent's change is refused once the window has closed; the office's is not.
--   * `pii.parent_book_care`: the parent's door: only a child of their own family, never after the window.
--   * `pii.parent_claim_payment`: the parent's claim, for their own family.
--   * `payment_claim_decide`: the office accepts (one `fee_payment`, route transfer, the claim's reference) or
--     rejects (with a reason the parent reads). Decided once.
--
-- A daycare-only child holds a place and no class (ADR 0157, ADR 0159 item 7): `child.band` (a grade code, foreign key
-- to grade) may be null. Filing such a child under a grade would put them on that grade's lists and fee rules. A child
-- in a class still has a band; nothing that writes a class enrolment changes. This relaxes one NOT NULL, nothing else.
alter table child alter column band drop not null;

-- ADDITIVE ONLY: seven new tables, three columns and four checks on fee_charge (all nullable, no row changed), seeded
-- rows, functions and access rows. Written to run twice.

-- ------------------------------------------------------------------ the rate card

create table if not exists care_rate (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references tenant(id) on delete cascade,
  from_months           integer not null check (from_months >= 0),       -- the child's age in whole months, from
  to_months             integer check (to_months > from_months),         -- up to, not including; null: no upper age
  rupees_per_daily_hour numeric(12, 2) not null check (rupees_per_daily_hour > 0),  -- a month's fee per daily hour
  effective_from        date not null check (effective_from = date_trunc('month', effective_from)::date),
  recorded_by           text not null check (btrim(recorded_by) <> ''),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, from_months, effective_from)
);

-- ------------------------------------------------------------------ clubs

create table if not exists club (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  campus_id      uuid not null references campus(id),
  name           text not null check (btrim(name) <> ''),
  min_age_months integer not null default 0 check (min_age_months >= 0),
  monthly_fee    numeric(12, 2) not null check (monthly_fee >= 0),
  capacity       integer check (capacity > 0),                            -- null: no limit set
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, campus_id, name)
);

create table if not exists club_session (
  club_id    uuid not null references club(id) on delete cascade,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  weekday    integer not null check (weekday between 1 and 5),            -- ISO: Monday 1
  starts_at  time not null,
  ends_at    time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (club_id, weekday, starts_at),
  check (ends_at > starts_at)
);

create table if not exists club_place (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  club_id    uuid not null references club(id),
  child_id   uuid not null references child(id),
  from_month date not null check (from_month = date_trunc('month', from_month)::date),
  to_month   date check (to_month = date_trunc('month', to_month)::date), -- the last month; null: until stopped
  joined_by  text not null check (btrim(joined_by) <> ''),
  stopped_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_month is null or to_month >= from_month),
  check ((to_month is null) = (stopped_by is null))
);
create index if not exists club_place_child_idx on club_place (child_id);

-- ------------------------------------------------------------------ bookings

create table if not exists care_booking (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenant(id) on delete cascade,
  child_id     uuid not null references child(id),
  campus_id    uuid not null references campus(id),
  month        date not null check (month = date_trunc('month', month)::date),
  version      integer not null check (version > 0),
  supersedes   uuid unique references care_booking(id),
  status       text not null check (status in ('booked', 'cancelled')),
  hours_a_day  numeric(5, 2) check (hours_a_day > 0),                     -- the week's hours / 5
  care_rate_id uuid references care_rate(id),
  rate         numeric(12, 2),                                           -- the rate row's rupees, as used
  fee          numeric(12, 2) check (fee > 0),                           -- rounded to the rupee once
  by_office    boolean not null,
  recorded_by  text not null check (btrim(recorded_by) <> ''),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (child_id, month, version),
  check ((version = 1) = (supersedes is null)),
  check ((status = 'booked') = (hours_a_day is not null and care_rate_id is not null and rate is not null
                                and fee is not null))
);
create index if not exists care_booking_month_idx on care_booking (tenant_id, month);

create table if not exists care_booking_slot (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  booking_id uuid not null references care_booking(id),
  weekday    integer not null check (weekday between 1 and 5),
  starts_at  time not null,
  ends_at    time not null,
  from_on    date not null,
  to_on      date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (to_on >= from_on)
);
create index if not exists care_booking_slot_booking_idx on care_booking_slot (booking_id);

drop trigger if exists care_booking_append_only on care_booking;
create trigger care_booking_append_only before update or delete on care_booking
  for each statement execute function internal.forbid_change();
drop trigger if exists care_booking_slot_append_only on care_booking_slot;
create trigger care_booking_slot_append_only before update or delete on care_booking_slot
  for each statement execute function internal.forbid_change();

-- ------------------------------------------------------------------ payment claims

create table if not exists pii.payment_claim (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenant(id) on delete cascade,
  family_id      uuid not null references public.family(id),
  parent_id      uuid not null references public.parent(id),
  amount         numeric(12, 2) not null check (amount > 0),
  paid_on        date not null,
  reference      text not null check (btrim(reference) <> ''),           -- the UPI or bank reference
  screenshot_id  uuid not null unique,                                   -- the file's name in the private store
  status         text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected')),
  reason         text,                                                   -- why rejected, in words the parent reads
  decided_by     text,
  decided_at     timestamptz,
  fee_payment_id uuid unique references public.fee_payment(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((status = 'submitted') = (decided_at is null)),
  check ((decided_at is null) = (decided_by is null)),
  check (decided_by is null or btrim(decided_by) <> ''),
  check ((status = 'accepted') = (fee_payment_id is not null)),
  check ((status = 'rejected') = (btrim(coalesce(reason, '')) <> ''))
);
create index if not exists payment_claim_family_idx on pii.payment_claim (family_id);
create index if not exists payment_claim_open_idx on pii.payment_claim (tenant_id) where status = 'submitted';

-- a claim is decided once; nothing else about it moves and it is never deleted
create or replace function internal.payment_claim_decided_once() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a payment claim is never deleted';
  end if;
  if old.status <> 'submitted' or new.status = 'submitted'
     or (new.id, new.tenant_id, new.family_id, new.parent_id, new.amount, new.paid_on, new.reference, new.screenshot_id)
        is distinct from
        (old.id, old.tenant_id, old.family_id, old.parent_id, old.amount, old.paid_on, old.reference, old.screenshot_id)
  then
    raise exception 'a payment claim is decided once';
  end if;
  return new;
end $$;
drop trigger if exists payment_claim_decided_once on pii.payment_claim;
create trigger payment_claim_decided_once before update or delete on pii.payment_claim
  for each row execute function internal.payment_claim_decided_once();

-- ------------------------------------------------------------------ a service line says what it is for

alter table fee_charge add column if not exists care_booking_id uuid references care_booking(id);
alter table fee_charge add column if not exists club_place_id uuid references club_place(id);
alter table fee_charge add column if not exists service_month date;
alter table fee_charge drop constraint if exists fee_charge_service_month_check;
alter table fee_charge add constraint fee_charge_service_month_check
  check (service_month is null or service_month = date_trunc('month', service_month)::date);
alter table fee_charge drop constraint if exists fee_charge_service_source_check;
alter table fee_charge add constraint fee_charge_service_source_check
  check ((care_booking_id is null and club_place_id is null)
         or (kind in ('service', 'reversal') and service_month is not null
             and (care_booking_id is null or club_place_id is null)));
alter table fee_charge drop constraint if exists fee_charge_daycare_source_check;
alter table fee_charge add constraint fee_charge_daycare_source_check
  check (kind <> 'service' or service <> 'daycare' or care_booking_id is not null);
alter table fee_charge drop constraint if exists fee_charge_club_source_check;
alter table fee_charge add constraint fee_charge_club_source_check
  check (kind <> 'service' or service <> 'after_school' or club_place_id is not null);
create index if not exists fee_charge_care_booking_idx on fee_charge (care_booking_id) where care_booking_id is not null;

-- ------------------------------------------------------------------ the rules

-- Books, changes or cancels (p_slots = []) one child's daycare for one month: a new version of the booking, the live
-- charge reversed and the new fee charged. p_slots: [{"weekday": 1-5, "starts_at": "13:30", "ends_at": "17:30"}, ...],
-- each to the month's end; a slot may say "from_on" (the start date, the same on every slot; default the 1st) for a
-- child who starts part-way through the month (ADR 0159 item 10). A parent's call (p_office false) is refused outside the booking window. → the version's id.
create or replace function care_book(p_tenant uuid, p_child uuid, p_campus uuid, p_month date, p_slots jsonb,
                                     p_actor text, p_office boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  win jsonb; opens date; closes date; today date; month_end date; start_day date;
  fam uuid; plan uuid; bday date; age_months integer;
  r care_rate; old care_booking; live fee_charge;
  minutes integer := 0; hours numeric(5, 2); fee numeric(12, 2); made uuid; s jsonb; a time; b time;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a booking says who made it';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a booking is for a calendar month, named by its 1st';
  end if;
  month_end := (p_month + interval '1 month - 1 day')::date;
  select fc.family_id into fam from family_child fc join child c on c.id = fc.child_id and c.active
  where fc.child_id = p_child and fc.tenant_id = p_tenant;
  if fam is null then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;
  if not exists (select 1 from campus where id = p_campus and tenant_id = p_tenant) then
    raise exception 'not a campus of this school';
  end if;

  select value into win from config where tenant_id = p_tenant and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)';
  end if;
  opens := (p_month - interval '1 month')::date + ((win ->> 'opens_on_day')::int - 1);
  closes := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);
  if not p_office then
    today := internal.school_day(p_tenant, now());
    if today > closes then
      raise exception 'bookings for % closed on %; the office can change it', to_char(p_month, 'FMMonth YYYY'),
        to_char(closes, 'FMDD Mon');
    elsif today < opens then
      raise exception 'bookings for % open on %', to_char(p_month, 'FMMonth YYYY'), to_char(opens, 'FMDD Mon');
    end if;
  end if;

  -- the week: whole quarter hours inside opening hours, no two ranges of a day overlapping
  if jsonb_typeof(coalesce(p_slots, '[]')) <> 'array' then
    raise exception 'slots are a list';
  end if;
  -- the start date: the 1st, or the day a child starts part-way through the month (one date for the whole booking)
  if (select count(distinct coalesce((x ->> 'from_on')::date, p_month))
      from jsonb_array_elements(coalesce(p_slots, '[]')) x) > 1 then
    raise exception 'a booking has one start date';
  end if;
  start_day := coalesce((select (x ->> 'from_on')::date from jsonb_array_elements(coalesce(p_slots, '[]')) x
                         where x ? 'from_on' limit 1), p_month);
  for s in select * from jsonb_array_elements(coalesce(p_slots, '[]')) loop
    a := (s ->> 'starts_at')::time;
    b := (s ->> 'ends_at')::time;
    if (s ->> 'weekday')::int not between 1 and 5 then
      raise exception 'daycare is booked Monday to Friday';
    elsif a is null or b is null or b <= a then
      raise exception 'a time range ends after it starts';
    elsif a < (win ->> 'opens_at')::time or b > (win ->> 'closes_at')::time then
      raise exception 'daycare is open % to %', win ->> 'opens_at', win ->> 'closes_at';
    elsif (extract(epoch from a)::int / 60) % (win ->> 'step_minutes')::int <> 0
          or (extract(epoch from b)::int / 60) % (win ->> 'step_minutes')::int <> 0 then
      raise exception 'times are in % minute steps', win ->> 'step_minutes';
    elsif start_day not between p_month and month_end then
      raise exception 'a booking starts inside its month';
    elsif coalesce((s ->> 'to_on')::date, month_end) <> month_end then
      raise exception 'a booking runs to the month''s end: an early end is not decided';
    end if;
    minutes := minutes + (extract(epoch from b - a)::int / 60);
  end loop;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_slots, '[]')) with ordinality xs (x, i),
                  jsonb_array_elements(coalesce(p_slots, '[]')) with ordinality ys (y, j)
    where xs.i < ys.j and x ->> 'weekday' = y ->> 'weekday'
      and (x ->> 'starts_at')::time < (y ->> 'ends_at')::time and (y ->> 'starts_at')::time < (x ->> 'ends_at')::time
  ) then
    raise exception 'two time ranges of one day overlap';
  end if;

  select id into plan from fee_plan where tenant_id = p_tenant and p_month between starts_on and ends_on
  order by starts_on desc limit 1;
  if plan is null then
    raise exception 'no fee plan covers %: the office adds the school year first', to_char(p_month, 'FMMonth YYYY');
  end if;

  if minutes > 0 then
    -- the child's age in whole months on the day before the 1st: a birthday on the 1st has not yet moved the band, so
    -- a new rate applies from the month after the birthday month (ADR 0159 item 11). Read through the log.
    insert into access_log (tenant_id, actor, child_id, action) values (p_tenant, p_actor, p_child, 'read_birthday');
    select birthday into bday from pii.child where child_id = p_child;
    if bday is null then
      raise exception 'the child has no birthday on record, so no age band: the office adds it first';
    end if;
    age_months := (extract(year from age(p_month - 1, bday)) * 12 + extract(month from age(p_month - 1, bday)))::int;
    select * into r from care_rate
    where tenant_id = p_tenant and effective_from <= p_month and from_months <= age_months
      and (to_months is null or age_months < to_months)
    order by effective_from desc, from_months desc limit 1;
    if r.id is null then
      raise exception 'no daycare rate for a child of % months in %', age_months, to_char(p_month, 'FMMonth YYYY');
    end if;
    hours := minutes / 300.0;  -- the week's minutes / 60 / 5 (the booked slots only: never a club session)
    -- a mid-month start with 15 days or fewer left (start date included) pays half; more, the full month
    fee := round(hours * r.rupees_per_daily_hour * case when month_end - start_day + 1 <= 15 then 0.5 else 1 end, 0);
  end if;

  select * into old from care_booking k where k.child_id = p_child and k.month = p_month
    and not exists (select 1 from care_booking n where n.supersedes = k.id)
  for update;
  if old.id is null and minutes = 0 then
    raise exception 'there is no booking to cancel';
  end if;

  insert into care_booking (tenant_id, child_id, campus_id, month, version, supersedes, status, hours_a_day, care_rate_id,
                            rate, fee, by_office, recorded_by)
  values (p_tenant, p_child, p_campus, p_month, coalesce(old.version, 0) + 1, old.id,
          case when minutes > 0 then 'booked' else 'cancelled' end, hours, r.id, r.rupees_per_daily_hour, fee, p_office,
          p_actor)
  returning id into made;
  insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
  select p_tenant, made, (x ->> 'weekday')::int, (x ->> 'starts_at')::time, (x ->> 'ends_at')::time, start_day, month_end
  from jsonb_array_elements(coalesce(p_slots, '[]')) x;

  -- the live charge of the last version, reversed (fee_charge is append-only)
  select c.* into live from fee_charge c
  where c.care_booking_id = old.id and c.kind = 'service'
    and not exists (select 1 from fee_charge x where x.reverses = c.id);
  if live.id is not null then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,
                            recorded_by, care_booking_id, service_month)
    values (live.tenant_id, live.plan_id, live.family_id, live.child_id, 'reversal', 'Reversal: ' || live.label,
            -live.amount, live.due_on, live.id,
            case when minutes > 0 then 'Daycare booking changed' else 'Daycare booking cancelled' end, p_actor,
            old.id, p_month);
  end if;
  if minutes > 0 then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            care_booking_id, service_month)
    values (p_tenant, plan, fam, p_child, 'service', 'daycare', 'Daycare, ' || to_char(p_month, 'FMMonth YYYY'), fee,
            closes, p_actor, made, p_month);
  end if;
  return made;
end $$;
revoke execute on function care_book(uuid, uuid, uuid, date, jsonb, text, boolean) from public;

-- The parent's door: a child of their own family, inside the window. → the version's id.
create or replace function pii.parent_book_care(p_parent uuid, p_child uuid, p_campus uuid, p_month date,
                                                p_slots jsonb) returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare t uuid;
begin
  select p.tenant_id into t from public.parent p
  join public.family_child fc on fc.family_id = p.family_id and fc.child_id = p_child
  where p.id = p_parent;
  if t is null then
    raise exception 'not a child of this family' using errcode = '42501';
  end if;
  return public.care_book(t, p_child, p_campus, p_month, p_slots, 'parent ' || p_parent, false);
end $$;

-- The parent's claim for their own family. It moves no balance. → the claim's id.
create or replace function pii.parent_claim_payment(p_parent uuid, p_amount numeric, p_paid_on date, p_reference text,
                                                    p_screenshot uuid) returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare p public.parent; made uuid;
begin
  select * into p from public.parent where id = p_parent;
  if p.id is null then
    raise exception 'not a parent' using errcode = '42501';
  end if;
  insert into pii.payment_claim (tenant_id, family_id, parent_id, amount, paid_on, reference, screenshot_id)
  values (p.tenant_id, p.family_id, p.id, p_amount, p_paid_on, btrim(coalesce(p_reference, '')), p_screenshot)
  returning id into made;
  return made;
end $$;

-- The office decides a claim, once: accept records one fee_payment (route transfer, the claim's reference, the amount
-- that reached the bank, the claim's by default); reject says why. → the payment's id, or null when rejected.
create or replace function payment_claim_decide(p_tenant uuid, p_claim uuid, p_accept boolean, p_amount numeric,
                                                p_reason text, p_actor text) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare cl pii.payment_claim; pay uuid;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a decision says who made it';
  end if;
  select * into cl from pii.payment_claim where id = p_claim and tenant_id = p_tenant for update;
  if cl.id is null then
    raise exception 'no such claim at this school';
  elsif cl.status <> 'submitted' then
    raise exception 'a payment claim is decided once';
  end if;
  if p_accept then
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, note, recorded_by)
    values (cl.tenant_id, cl.family_id, coalesce(p_amount, cl.amount), cl.paid_on, 'transfer', cl.reference,
            'Payment claim accepted', p_actor)
    returning id into pay;
    update pii.payment_claim set status = 'accepted', fee_payment_id = pay, decided_by = p_actor, decided_at = now(),
      updated_at = now() where id = cl.id;
  else
    if btrim(coalesce(p_reason, '')) = '' then
      raise exception 'a rejection says why, in words the parent reads';
    end if;
    update pii.payment_claim set status = 'rejected', reason = btrim(p_reason), decided_by = p_actor, decided_at = now(),
      updated_at = now() where id = cl.id;
  end if;
  return pay;
end $$;
revoke execute on function payment_claim_decide(uuid, uuid, boolean, numeric, text, text) from public;
revoke all on function pii.parent_book_care(uuid, uuid, uuid, date, jsonb),
  pii.parent_claim_payment(uuid, numeric, date, text, uuid) from public;

-- ------------------------------------------------------------------ seeded rows

-- Fee Structure AY 2027-28, existing students, "Day care": per daily hour a month, charged for the hours a day chosen
-- for the whole month. The old booking app already charges these, so they hold from December 2026 (ADR 0159).
create or replace function internal.care_rates_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into care_rate (tenant_id, from_months, to_months, rupees_per_daily_hour, effective_from, recorded_by)
  values (new.id, 0, 18, 3000, '2026-12-01', 'Fee Structure 2027-28'),
         (new.id, 18, 36, 2200, '2026-12-01', 'Fee Structure 2027-28'),
         (new.id, 36, null, 2000, '2026-12-01', 'Fee Structure 2027-28')
  on conflict (tenant_id, from_months, effective_from) do nothing;
  return null;
end $$;
drop trigger if exists zz_care_rates on tenant;
create trigger zz_care_rates after insert on tenant for each row execute function internal.care_rates_on_new_school();

insert into care_rate (tenant_id, from_months, to_months, rupees_per_daily_hour, effective_from, recorded_by)
select t.id, v.f, v.t, v.r, date '2026-12-01', 'Fee Structure 2027-28'
from tenant t cross join (values (0, 18, 3000), (18, 36, 2200), (36, null::int, 2000)) v (f, t, r)
on conflict (tenant_id, from_months, effective_from) do nothing;

-- the settings, once (the office edits them after): a new school copies them (internal.school_settings_on_new_school)
insert into config (tenant_id, key, value, description)
select t.id, v.key, v.value::jsonb, v.description
from tenant t cross join (values
  ('care.booking_window',
   '{"opens_on_day": 1, "closes_on_day": 25, "opens_at": "09:00", "closes_at": "18:00", "step_minutes": 15}',
   'Daycare booking (ADR 0159): a month''s booking opens on this day of the month before and closes at the end of closes_on_day (or that month''s last day); daycare opening hours and the step a time is booked in. After it closes only the office changes a booking.'),
  ('care.late_fee_per_day', '100',
   'Daycare: rupees a day after the 25th of the month before (Fee Structure 2027-28). Not charged by anything yet.'),
  ('fees.pay_to',
   '{"upi": "creducationtechnologies@icici", "account_name": "Creducation Technologies Pvt Ltd", "account_number": "098505005611", "ifsc": "ICIC0000985"}',
   'Where parents pay the school (Fee Structure 2027-28), shown on the parent''s Pay page.')
) v (key, value, description)
on conflict (tenant_id, key) do nothing;

-- ------------------------------------------------------------------ grants and access

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on care_rate, club, club_session, club_place, care_booking, care_booking_slot, pii.payment_claim
      to app_engine;
    grant insert, update on care_rate, club, club_session to app_engine;
    grant insert on club_place to app_engine;
    grant update (to_month, stopped_by, updated_at) on club_place to app_engine;
    grant update (status, reason, decided_by, decided_at, fee_payment_id, updated_at) on pii.payment_claim to app_engine;
    grant execute on function care_book(uuid, uuid, uuid, date, jsonb, text, boolean),
      payment_claim_decide(uuid, uuid, boolean, numeric, text, text) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on care_rate, club, club_session, club_place, care_booking, care_booking_slot, pii.payment_claim
      to app_web;
    -- the office edits rates and clubs (Nimish: "Karthik can do it"); a club place is joined and stopped
    grant insert, update on care_rate, club, club_session to app_web;
    grant insert on club_place to app_web;
    grant update (to_month, stopped_by, updated_at) on club_place to app_web;
    grant update (status, reason, decided_by, decided_at, fee_payment_id, updated_at) on pii.payment_claim to app_web;
    grant execute on function care_book(uuid, uuid, uuid, date, jsonb, text, boolean),
      payment_claim_decide(uuid, uuid, boolean, numeric, text, text),
      pii.parent_book_care(uuid, uuid, uuid, date, jsonb),
      pii.parent_claim_payment(uuid, numeric, date, text, uuid) to app_web;
  end if;
end $$;

-- Bookings, places and claims are the family record's kind (`staff`, the office in full, an educator nothing; ADR
-- 0143). The rate card and the club list are the school's published offer.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'care_rate', null, null, null, 'school_wide', 'the published daycare rate card'),
  ('public', 'club', null, null, null, 'school_wide', 'the published list of after-school clubs'),
  ('public', 'club_session', null, null, null, 'school_wide', 'the published list of after-school clubs'),
  ('public', 'club_place', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'care_booking', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'care_booking_slot', 'staff', 'id', 'staff', 'child_data', null),
  ('pii', 'payment_claim', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
