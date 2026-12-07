-- School-OS slice F2, the fee account for 2027-28 (M9; docs/loop/notes/school-os.md §3; ADRs 0141, 0142, 0144).
--
-- The fee plan (seeded from the two fee sheets for 2027-28, existing students and new admissions; every rupee, date,
-- percent and fraction below is a row, never code):
--   * `fee_plan`: one school year's rule values: the year it covers (June to May), the sibling and pay-in-full percents,
--     the cap on a child's benefits, the late fee a day, the referral amount, the switching months, and how many days
--     apart a bank line and a recorded payment may be and still be proposed as one (ADR 0144, not from the sheets).
--   * `fee_band`: an annual fee (Playgroup; Nursery; Junior and Senior KG; Grade 1; Grade 2, 3 and 4), with its four
--     heads in `fee_head`. `fee_band_grade` says which band each grade pays: Grade 5 pays Grade 4's (ADR 0141 item 10).
--   * `fee_instalment`: the three payments of the year: the seat line (a fixed amount; "seat confirmation" for a child
--     who continues, "seat booking advance" for a new one) and two instalments that share the rest of the annual fee.
--   * `fee_one_time`: the registration and admission fees a new joiner pays once.
--   * `fee_part_year`: the months a child who joins part-way pays for, by the month of joining (June 12 ... May 1).
--   * `fee_example`: the sheets' worked examples, so a test and the live check compare the code to the sheet.
--
-- The account (append-only: money is never edited, a mistake is reversed by a new line; ADR 0141, brief rule 5):
--   * `fee_charge`: one line a family owes, for a child: an instalment, a one-time fee, a late fee, a benefit (a minus),
--     or the reversal of an earlier line (its exact opposite, once).
--   * `fee_payment`: money the office records: amount, date, route (transfer, cheque or cash), its reference (the bank's
--     reference, the cheque number, the cash receipt number), or the reversal of an earlier payment (exact opposite, once).
--   * `fee_cheque_event`: a cheque cleared or bounced, once. A bounce writes the reversal of the cheque's payment here,
--     in the database, so the amount is back on the balance in the same step.
--   * `fee_account` (a view): each family's owed, paid and balance: charges minus payments, nothing else.
--   * `fee_bank_statement`, `pii.fee_bank_line`: a statement the office uploads and its credit lines (the narration
--     carries payers' names, so the lines are in `pii`); `fee_bank_match`: a person's confirmation that a line is a
--     recorded payment, or a note setting it aside.
--   * `pii.child_birthday`: the one logged door to a child's birthday (the younger child gets the sibling benefit, ADR
--     0142); the engine has no rights on `pii.child`.
--
-- ADDITIVE ONLY: new tables, a view, functions, triggers and access rows. No existing table is altered and no existing
-- row changed. Written to run twice.

create table if not exists fee_plan (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenant(id) on delete cascade,
  year_label          text not null,                      -- '2027-28', as academic_year.label
  starts_on           date not null,                      -- the year the annual fee covers: June to May (sheet, note 6)
  ends_on             date not null,
  sibling_percent     numeric(5, 2) not null check (sibling_percent >= 0),
  pay_in_full_percent numeric(5, 2) not null check (pay_in_full_percent >= 0),
  benefit_cap         numeric(12, 2) not null check (benefit_cap >= 0),  -- sibling + pay-in-full, per child per year
  late_fee_per_day    numeric(12, 2) not null check (late_fee_per_day >= 0),
  referral_amount     numeric(12, 2) not null check (referral_amount >= 0),
  switching_months    integer not null check (switching_months >= 0),
  match_days          integer not null check (match_days >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, year_label),
  check (ends_on > starts_on)
);

create table if not exists fee_band (
  plan_id    uuid not null references fee_plan(id) on delete cascade,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  code       text not null,
  name       text not null,                               -- as the sheet says it: 'Junior KG & Senior KG'
  annual_fee numeric(12, 2) not null check (annual_fee > 0),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, code)
);

create table if not exists fee_head (
  plan_id    uuid not null,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  band_code  text not null,
  head       text not null check (head in ('tuition', 'enrichment', 'resources', 'other')),
  name       text not null,
  amount     numeric(12, 2) not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, band_code, head),
  foreign key (plan_id, band_code) references fee_band (plan_id, code) on delete cascade
);

create table if not exists fee_band_grade (
  plan_id    uuid not null,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  grade_code text not null,
  band_code  text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, grade_code),
  foreign key (plan_id, band_code) references fee_band (plan_id, code) on delete cascade,
  foreign key (tenant_id, grade_code) references grade (tenant_id, code)
);

create table if not exists fee_instalment (
  plan_id      uuid not null references fee_plan(id) on delete cascade,
  tenant_id    uuid not null references tenant(id) on delete cascade,
  seq          integer not null check (seq > 0),
  name         text not null,                             -- for a child who continues
  new_name     text not null,                             -- for a new joiner
  due_on       date not null,
  fixed_amount numeric(12, 2) check (fixed_amount > 0),   -- the seat line
  share        numeric(6, 5) check (share > 0 and share <= 1),  -- a share of what is left after the fixed lines
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (plan_id, seq),
  check ((fixed_amount is null) <> (share is null))
);

create table if not exists fee_one_time (
  plan_id    uuid not null references fee_plan(id) on delete cascade,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  code       text not null check (code in ('registration', 'admission')),
  name       text not null,
  amount     numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, code)
);

create table if not exists fee_part_year (
  plan_id    uuid not null references fee_plan(id) on delete cascade,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  month      integer not null check (month between 1 and 12),  -- the calendar month of joining
  months     integer not null check (months between 1 and 12), -- the months paid for, the joining month included
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, month)
);

create table if not exists fee_example (
  plan_id    uuid not null references fee_plan(id) on delete cascade,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  name       text not null,
  grade_code text not null,
  intake     text not null check (intake in ('new', 'continuing')),
  joined_on  date,                                        -- set only for a part-year example
  annual_fee numeric(12, 2) not null,                     -- the child's annual fee, part-year when joined part-way
  at_start   numeric(12, 2),                              -- the seat line, plus one-time fees for a new joiner
  first      numeric(12, 2),                              -- the 1st instalment
  second     numeric(12, 2),                              -- the 2nd instalment
  total      numeric(12, 2) not null,                     -- all of the year's charges
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, name)
);

-- ------------------------------------------------------------------ the account

create table if not exists fee_charge (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  plan_id        uuid not null references fee_plan(id),
  family_id      uuid not null references family(id),
  child_id       uuid references child(id),
  kind           text not null check (kind in ('instalment', 'one_time', 'late_fee', 'benefit', 'reversal')),
  instalment_seq integer,
  one_time_code  text,
  benefit        text check (benefit in ('sibling', 'pay_in_full', 'referral', 'switching')),
  label          text not null check (btrim(label) <> ''),  -- what the office and a parent read
  amount         numeric(12, 2) not null check (amount <> 0),
  due_on         date not null,
  reverses       uuid unique references fee_charge(id),
  note           text,
  recorded_by    text not null check (btrim(recorded_by) <> ''),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((kind = 'reversal') = (reverses is not null)),
  check (kind not in ('instalment', 'one_time', 'late_fee') or amount > 0),
  check ((kind = 'instalment') = (instalment_seq is not null)),
  check ((kind = 'one_time') = (one_time_code is not null)),
  check ((kind = 'benefit') = (benefit is not null)),
  check (kind <> 'benefit' or amount < 0),
  check (kind <> 'instalment' or child_id is not null),
  check (kind <> 'one_time' or child_id is not null),
  check (kind <> 'benefit' or child_id is not null),
  -- what a person enters by hand says why: a reversal, a late fee, a referral or switching benefit
  check (not (kind in ('reversal', 'late_fee') or benefit in ('referral', 'switching')) or btrim(coalesce(note, '')) <> '')
);
create index if not exists fee_charge_family_idx on fee_charge (family_id);
create index if not exists fee_charge_child_idx on fee_charge (child_id);
-- a new joiner is charged each one-time fee once, ever, for the year (brief §3 line 3); a reversal does not reopen it
create unique index if not exists fee_charge_one_time_once on fee_charge (plan_id, child_id, one_time_code) where kind = 'one_time';

create table if not exists fee_payment (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  family_id   uuid not null references family(id),
  amount      numeric(12, 2) not null check (amount <> 0),
  paid_on     date not null,
  route       text not null check (route in ('transfer', 'cheque', 'cash')),
  reference   text,                                       -- bank reference; cheque number; cash receipt number
  bank        text,                                       -- a cheque's bank
  reverses    uuid unique references fee_payment(id),
  note        text,
  recorded_by text not null check (btrim(recorded_by) <> ''),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((reverses is null) = (amount > 0)),
  check (reverses is null or btrim(coalesce(note, '')) <> ''),
  -- cash has a receipt number, a cheque its number (ADR 0142)
  check (route = 'transfer' or btrim(coalesce(reference, '')) <> '')
);
create index if not exists fee_payment_family_idx on fee_payment (family_id);

create table if not exists fee_cheque_event (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  payment_id  uuid not null unique references fee_payment(id),  -- a cheque clears or bounces once
  event       text not null check (event in ('cleared', 'bounced')),
  on_date     date not null,
  recorded_by text not null check (btrim(recorded_by) <> ''),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists fee_bank_statement (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  file_name  text not null,
  from_on    date,                                        -- the first and last dates of its credit lines
  to_on      date,
  loaded_by  text not null check (btrim(loaded_by) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists pii.fee_bank_line (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenant(id) on delete cascade,
  statement_id        uuid not null references public.fee_bank_statement(id),
  line_on             date not null,
  amount              numeric(12, 2) not null check (amount > 0),  -- money in; withdrawals are not read
  narration           text not null default '',
  reference           text not null default '',
  proposed_payment_id uuid references public.fee_payment(id),      -- the one payment of this amount and date, if one
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- the same line in a second upload is the same line
  unique (tenant_id, line_on, amount, narration, reference)
);

create table if not exists fee_bank_match (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  line_id     uuid not null unique references pii.fee_bank_line(id),
  payment_id  uuid unique references fee_payment(id),     -- null: set aside, with a note (not a fee)
  note        text,
  matched_by  text not null check (btrim(matched_by) <> ''),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (payment_id is not null or btrim(coalesce(note, '')) <> '')
);

-- Money is never edited (brief rule 5): statement-level, so it fires even on an empty table.
drop trigger if exists fee_charge_append_only on fee_charge;
create trigger fee_charge_append_only before update or delete on fee_charge
  for each statement execute function internal.forbid_change();
drop trigger if exists fee_payment_append_only on fee_payment;
create trigger fee_payment_append_only before update or delete on fee_payment
  for each statement execute function internal.forbid_change();
drop trigger if exists fee_cheque_event_append_only on fee_cheque_event;
create trigger fee_cheque_event_append_only before update or delete on fee_cheque_event
  for each statement execute function internal.forbid_change();
drop trigger if exists fee_bank_match_append_only on fee_bank_match;
create trigger fee_bank_match_append_only before update or delete on fee_bank_match
  for each statement execute function internal.forbid_change();

-- A reversal is the exact opposite of one line of the same family (and plan, and child), never of a reversal.
create or replace function internal.fee_charge_reversal() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare o fee_charge;
begin
  if new.reverses is null then
    return new;
  end if;
  select * into o from fee_charge where id = new.reverses;
  if o.id is null or o.kind = 'reversal' or o.family_id <> new.family_id or o.plan_id <> new.plan_id
     or o.child_id is distinct from new.child_id or new.amount <> -o.amount then
    raise exception 'a reversal is the exact opposite of one charge of the same family';
  end if;
  return new;
end $$;
drop trigger if exists fee_charge_reversal on fee_charge;
create trigger fee_charge_reversal before insert on fee_charge for each row execute function internal.fee_charge_reversal();

create or replace function internal.fee_payment_reversal() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare o fee_payment;
begin
  if new.reverses is null then
    return new;
  end if;
  select * into o from fee_payment where id = new.reverses;
  if o.id is null or o.reverses is not null or o.family_id <> new.family_id or o.route <> new.route
     or new.amount <> -o.amount then
    raise exception 'a reversal is the exact opposite of one payment of the same family';
  end if;
  return new;
end $$;
drop trigger if exists fee_payment_reversal on fee_payment;
create trigger fee_payment_reversal before insert on fee_payment for each row execute function internal.fee_payment_reversal();

-- A cheque event is for a cheque that stands (not a reversal, not reversed). A bounce reverses the cheque's payment.
create or replace function internal.fee_cheque_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from fee_payment p where p.id = new.payment_id and p.route = 'cheque' and p.reverses is null)
     or exists (select 1 from fee_payment r where r.reverses = new.payment_id) then
    raise exception 'only a cheque that stands can clear or bounce';
  end if;
  return new;
end $$;
drop trigger if exists fee_cheque_check on fee_cheque_event;
create trigger fee_cheque_check before insert on fee_cheque_event for each row execute function internal.fee_cheque_check();

create or replace function internal.fee_cheque_bounced() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.event = 'bounced' then
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, bank, reverses, note, recorded_by)
    select p.tenant_id, p.family_id, -p.amount, new.on_date, p.route, p.reference, p.bank, p.id, 'Cheque bounced',
           new.recorded_by
    from fee_payment p where p.id = new.payment_id;
  end if;
  return new;
end $$;
drop trigger if exists fee_cheque_bounced on fee_cheque_event;
create trigger fee_cheque_bounced after insert on fee_cheque_event for each row execute function internal.fee_cheque_bounced();

-- A match pairs a bank line with a payment that stands, of the same amount, paid by transfer or cheque.
create or replace function internal.fee_bank_match_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.payment_id is not null and not exists (
    select 1 from fee_payment p join pii.fee_bank_line l on l.id = new.line_id
    where p.id = new.payment_id and p.reverses is null and p.route in ('transfer', 'cheque') and p.amount = l.amount
      and p.tenant_id = l.tenant_id
      and not exists (select 1 from fee_payment r where r.reverses = p.id)
  ) then
    raise exception 'a bank line matches one standing payment of the same amount, by transfer or cheque';
  end if;
  return new;
end $$;
drop trigger if exists fee_bank_match_check on fee_bank_match;
create trigger fee_bank_match_check before insert on fee_bank_match for each row execute function internal.fee_bank_match_check();

-- Each family's account: charges minus payments. Read with the reader's own rights (row access applies).
create or replace view fee_account with (security_invoker = true) as
select f.tenant_id, f.id as family_id,
       coalesce((select sum(c.amount) from fee_charge c where c.family_id = f.id), 0)::numeric(12, 2) as owed,
       coalesce((select sum(p.amount) from fee_payment p where p.family_id = f.id), 0)::numeric(12, 2) as paid,
       (coalesce((select sum(c.amount) from fee_charge c where c.family_id = f.id), 0)
        - coalesce((select sum(p.amount) from fee_payment p where p.family_id = f.id), 0))::numeric(12, 2) as balance
from family f;

-- A child's birthday, for which child of a family is younger. Logged as read, like pii.read_child.
create or replace function pii.child_birthday(p_child_id uuid, p_actor text) returns date
language plpgsql security definer set search_path = pii, public as $$
declare b date;
begin
  insert into public.access_log (tenant_id, actor, child_id, action)
  select c.tenant_id, p_actor, c.child_id, 'read_birthday' from pii.child c where c.child_id = p_child_id;
  select c.birthday into b from pii.child c where c.child_id = p_child_id;
  return b;
end $$;
revoke execute on function pii.child_birthday(uuid, text) from public;

-- ------------------------------------------------------------------ the 2027-28 plan, from the two fee sheets

create or replace function internal.fee_plan_2027(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p uuid;
begin
  insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                        late_fee_per_day, referral_amount, switching_months, match_days)
  values (p_tenant, '2027-28', '2027-06-01', '2028-05-31', 5, 5, 10000, 100, 5000, 3, 2)
  on conflict (tenant_id, year_label) do nothing;
  select id into p from fee_plan where tenant_id = p_tenant and year_label = '2027-28';

  insert into fee_band (plan_id, tenant_id, code, name, annual_fee, sort_order) values
    (p, p_tenant, 'PG', 'Playgroup', 96000, 1),
    (p, p_tenant, 'N', 'Nursery', 110000, 2),
    (p, p_tenant, 'KG', 'Junior KG & Senior KG', 130000, 3),
    (p, p_tenant, 'G1', 'Grade 1', 150000, 4),
    (p, p_tenant, 'G2-4', 'Grade 2, 3 & 4', 165000, 5)
  on conflict do nothing;

  insert into fee_head (plan_id, tenant_id, band_code, head, name, amount)
  select p, p_tenant, v.band, v.head, v.name, v.amount
  from (values
    ('PG', 'tuition', 'Tuition fee', 70000), ('PG', 'enrichment', 'Enrichment fee', 4500),
    ('PG', 'resources', 'Resources fee', 500), ('PG', 'other', 'Other charges', 21000),
    ('N', 'tuition', 'Tuition fee', 80500), ('N', 'enrichment', 'Enrichment fee', 7500),
    ('N', 'resources', 'Resources fee', 500), ('N', 'other', 'Other charges', 21500),
    ('KG', 'tuition', 'Tuition fee', 97500), ('KG', 'enrichment', 'Enrichment fee', 7500),
    ('KG', 'resources', 'Resources fee', 500), ('KG', 'other', 'Other charges', 24500),
    ('G1', 'tuition', 'Tuition fee', 112000), ('G1', 'enrichment', 'Enrichment fee', 7500),
    ('G1', 'resources', 'Resources fee', 5500), ('G1', 'other', 'Other charges', 25000),
    ('G2-4', 'tuition', 'Tuition fee', 123000), ('G2-4', 'enrichment', 'Enrichment fee', 8500),
    ('G2-4', 'resources', 'Resources fee', 6000), ('G2-4', 'other', 'Other charges', 27500)
  ) v (band, head, name, amount)
  on conflict do nothing;

  -- Grade 5 pays Grade 4's fee (ADR 0141 item 10); a grade the school does not have is skipped
  insert into fee_band_grade (plan_id, tenant_id, grade_code, band_code)
  select p, p_tenant, v.grade, v.band
  from (values ('PG', 'PG'), ('N', 'N'), ('K1', 'KG'), ('K2', 'KG'), ('G1', 'G1'),
               ('G2', 'G2-4'), ('G3', 'G2-4'), ('G4', 'G2-4'), ('G5', 'G2-4')) v (grade, band)
  where exists (select 1 from grade g where g.tenant_id = p_tenant and g.code = v.grade)
  on conflict do nothing;

  insert into fee_instalment (plan_id, tenant_id, seq, name, new_name, due_on, fixed_amount, share) values
    (p, p_tenant, 1, 'Seat confirmation', 'Seat booking advance', '2026-12-15', 25000, null),
    (p, p_tenant, 2, '1st instalment', '1st instalment', '2027-03-20', null, 0.5),
    (p, p_tenant, 3, '2nd instalment', '2nd instalment', '2027-11-20', null, 0.5)
  on conflict do nothing;

  insert into fee_one_time (plan_id, tenant_id, code, name, amount) values
    (p, p_tenant, 'registration', 'Registration fee', 1000),
    (p, p_tenant, 'admission', 'Admission fee', 10000)
  on conflict do nothing;

  -- "the annual fee covers 12 months (June to May). You pay only for the months left, including the joining month"
  insert into fee_part_year (plan_id, tenant_id, month, months)
  select p, p_tenant, m, 12 - ((m + 6) % 12) from generate_series(1, 12) m
  on conflict do nothing;

  -- the sheets' worked examples: both "How you pay" tables, row by row, and the December joiner (note 6)
  insert into fee_example (plan_id, tenant_id, name, grade_code, intake, joined_on, annual_fee, at_start, first, second, total)
  select p, p_tenant, v.name, v.grade, v.intake, v.joined::date, v.annual, v.at_start, v.first, v.second, v.total
  from (values
    ('Existing: Playgroup', 'PG', 'continuing', null, 96000, 25000, 35500, 35500, 96000),
    ('Existing: Nursery', 'N', 'continuing', null, 110000, 25000, 42500, 42500, 110000),
    ('Existing: Junior KG & Senior KG', 'K1', 'continuing', null, 130000, 25000, 52500, 52500, 130000),
    ('Existing: Grade 1', 'G1', 'continuing', null, 150000, 25000, 62500, 62500, 150000),
    ('Existing: Grade 2, 3 & 4', 'G3', 'continuing', null, 165000, 25000, 70000, 70000, 165000),
    ('New: Playgroup', 'PG', 'new', null, 96000, 36000, 35500, 35500, 107000),
    ('New: Nursery', 'N', 'new', null, 110000, 36000, 42500, 42500, 121000),
    ('New: Junior KG & Senior KG', 'K2', 'new', null, 130000, 36000, 52500, 52500, 141000),
    ('New: Grade 1', 'G1', 'new', null, 150000, 36000, 62500, 62500, 161000),
    ('New: Grade 2, 3 & 4', 'G3', 'new', null, 165000, 36000, 70000, 70000, 176000),
    ('New: joining in December, Grade 1', 'G1', 'new', '2027-12-01', 75000, null, null, null, 86000)
  ) v (name, grade, intake, joined, annual, at_start, first, second, total)
  where exists (select 1 from grade g where g.tenant_id = p_tenant and g.code = v.grade)
  on conflict do nothing;
end $$;

create or replace function internal.fee_plan_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.fee_plan_2027(new.id);
  return new;
end $$;

-- after the grades are made (same-event triggers fire in name order)
drop trigger if exists zz_fee_plan on tenant;
create trigger zz_fee_plan after insert on tenant for each row execute function internal.fee_plan_on_new_school();

select internal.fee_plan_2027(id) from tenant;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on fee_plan, fee_band, fee_head, fee_band_grade, fee_instalment, fee_one_time, fee_part_year,
      fee_example, fee_charge, fee_payment, fee_cheque_event, fee_bank_statement, fee_bank_match, fee_account to app_engine;
    grant insert on fee_charge, fee_bank_statement to app_engine;
    grant select, insert, update on pii.fee_bank_line to app_engine;
    grant execute on function pii.child_birthday(uuid, text) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on fee_plan, fee_band, fee_head, fee_band_grade, fee_instalment, fee_one_time, fee_part_year,
      fee_example, fee_charge, fee_payment, fee_cheque_event, fee_bank_statement, fee_bank_match, fee_account,
      pii.fee_bank_line to app_web;
    -- the office records a payment, reverses a payment or a charge, marks a cheque, confirms a bank line
    grant insert on fee_charge, fee_payment, fee_cheque_event, fee_bank_match to app_web;
  end if;
end $$;

-- Reached as the family record is (ADR 0143 item 7): the kind `staff`, in full only by the 'everything' group (the
-- office); an educator sees no row. The plan is the school's published fee sheet: school-wide.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'fee_plan', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_band', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_head', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_band_grade', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_instalment', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_one_time', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_part_year', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_example', null, null, null, 'school_wide', 'the published fee plan'),
  ('public', 'fee_charge', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'fee_payment', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'fee_cheque_event', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'fee_bank_statement', 'staff', 'id', 'staff', 'child_data', null),
  ('pii', 'fee_bank_line', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'fee_bank_match', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
