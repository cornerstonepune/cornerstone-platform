-- Vendor bills and rent, and the profit and loss of each business and legal entity (ADR 0283; Nimish, 22 Dec 2026: "reshaping everything on
-- finance from an accounting point of view"; "help us map income, expenses etc. to the right entities").
--
--   * `pii.finance_bill`: a bill the school owes a vendor or a landlord: whose, what for, the month it is a cost of, and which business, campus and
--     entity bears it. A bill is never changed: it is paid once, or cancelled with a why and entered again.
--   * `finance_pnl_get`: what each business earned and cost between two months. A year's tuition is earned over the year's months, not when an
--     instalment falls due; everything else in its own month.
--
-- Only an owner's doors read or write it. ADDITIVE ONLY. Written to run twice.

create table if not exists pii.finance_bill (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenant(id) on delete cascade,
  vendor        text not null check (btrim(vendor) <> '' and length(vendor) <= 120),
  kind          text not null check (btrim(kind) <> ''),
  bill_no       text check (bill_no is null or (btrim(bill_no) <> '' and length(bill_no) <= 60)),
  billed_on     date not null,
  due_on        date not null,
  for_month     date not null check (for_month = date_trunc('month', for_month)::date),
  amount        numeric(12, 2) not null check (amount > 0),
  gst_amount    numeric(12, 2) not null default 0 check (gst_amount >= 0 and gst_amount < amount),
  business      text not null check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  campus_id     uuid references campus(id),
  entity_id     uuid not null references pii.legal_entity(id),
  note          text check (note is null or (btrim(note) <> '' and length(note) <= 300)),
  entered_by    uuid not null references staff(id),
  paid_on       date,
  paid_ref      text,
  tds_amount    numeric(12, 2) not null default 0 check (tds_amount >= 0 and tds_amount < amount),
  paid_by       uuid references staff(id),
  cancelled_at  timestamptz,
  cancelled_by  uuid references staff(id),
  cancelled_why text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (num_nonnulls(paid_on, paid_ref, paid_by) in (0, 3)),
  check (paid_ref is null or btrim(paid_ref) <> ''),
  check (paid_on is not null or tds_amount = 0),
  check (num_nonnulls(cancelled_at, cancelled_by, cancelled_why) in (0, 3)),
  check (cancelled_why is null or btrim(cancelled_why) <> '')
);
create index if not exists finance_bill_month on pii.finance_bill (tenant_id, for_month);
create index if not exists finance_bill_open on pii.finance_bill (tenant_id, due_on) where paid_on is null and cancelled_at is null;
-- one vendor's bill number is entered once in an accounting year (April to March): many vendors begin again at 1 each April
create unique index if not exists finance_bill_once on pii.finance_bill (tenant_id, lower(btrim(vendor)), lower(btrim(bill_no)), (extract(year from billed_on - interval '3 months')))
  where bill_no is not null and cancelled_at is null;

-- What a bill says never changes; it may only be paid, once, or cancelled, once.
create or replace function internal.finance_bill_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_marks text[] := array['paid_on', 'paid_ref', 'paid_by', 'tds_amount', 'cancelled_at', 'cancelled_by', 'cancelled_why', 'updated_at'];
begin
  if tg_op = 'DELETE' then
    if not exists (select from tenant where id = old.tenant_id) then return old; end if;
    raise exception 'a bill is never deleted: cancel it, saying why';
  end if;
  if to_jsonb(new) - v_marks <> to_jsonb(old) - v_marks then raise exception 'a bill is never changed: cancel it, saying why, and enter it again'; end if;
  if old.cancelled_at is not null then raise exception 'that bill is cancelled'; end if;
  if old.paid_on is not null and new.cancelled_at is not null then raise exception 'that bill is already paid: it can no longer be cancelled'; end if;
  if old.paid_on is not null and (new.paid_on, new.paid_ref, new.paid_by, new.tds_amount) is distinct from (old.paid_on, old.paid_ref, old.paid_by, old.tds_amount) then
    raise exception 'that bill is already paid';
  end if;
  return new;
end $$;
drop trigger if exists finance_bill_kept on pii.finance_bill;
create trigger finance_bill_kept before update or delete on pii.finance_bill for each row execute function internal.finance_bill_kept();

-- Whether a switch is on for an entity in a month (ADR 0281's rule: the newest word for the latest month not after it).
create or replace function internal.finance_on(p_entity uuid, p_item text, p_month date) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select x.is_on from pii.finance_switch x where x.entity_id = p_entity and x.item = p_item and x.from_month <= p_month
                   order by x.from_month desc, x.created_at desc limit 1), false)
$$;

-- What a bill can be for: the school's own list.
insert into config (tenant_id, key, value)
select t.id, 'finance.bill_kinds', '["Rent", "Electricity & water", "Internet & software", "Food & catering", "Transport & fuel", "Housekeeping & security", "Repairs & maintenance", "Books & materials", "Marketing", "Professional fees", "Furniture & equipment", "Insurance & taxes", "Other"]'::jsonb
from tenant t
on conflict do nothing;

-- ------------------------------------------------------------------ the founders' doors

-- The bills of a month (what they are a cost of) and every unpaid one, whatever its month; the kinds; which entities keep tax (TDS) this month.
create or replace function public.finance_bills_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_from date;
begin
  perform internal.finance_founder();
  v_today := coalesce(internal.school_day(v_tenant, now()), current_date);
  v_from := date_trunc('month', coalesce(p_month, v_today))::date;
  return jsonb_build_object(
    'month', to_char(v_from, 'YYYY-MM'), 'today', v_today,
    'kinds', coalesce((select value from config where tenant_id = v_tenant and key = 'finance.bill_kinds'), '["Other"]'),
    'tds', coalesce((select jsonb_agg(e.id) from pii.legal_entity e where e.tenant_id = v_tenant
                     and internal.finance_on(e.id, 'tds', date_trunc('month', v_today)::date)), '[]'),
    'bills', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'vendor', b.vendor, 'kind', b.kind, 'bill_no', b.bill_no, 'billed_on', b.billed_on, 'due_on', b.due_on,
               'for_month', to_char(b.for_month, 'YYYY-MM'), 'amount', b.amount, 'gst_amount', b.gst_amount, 'business', b.business, 'campus_id', b.campus_id,
               'campus', k.name, 'entity_id', b.entity_id, 'entity', n.name, 'note', b.note, 'paid_on', b.paid_on, 'paid_ref', b.paid_ref, 'tds_amount', b.tds_amount,
               'state', case when b.cancelled_at is not null then 'cancelled' when b.paid_on is not null then 'paid' when b.due_on < v_today then 'late' else 'unpaid' end,
               'cancelled_why', b.cancelled_why, 'who', p.name)
             order by b.cancelled_at is not null, b.paid_on is not null, b.due_on, b.vendor, b.id)
      from pii.finance_bill b join pii.legal_entity n on n.id = b.entity_id left join campus k on k.id = b.campus_id left join pii.staff p on p.staff_id = b.entered_by
      where b.tenant_id = v_tenant and (b.for_month = v_from or (b.paid_on is null and b.cancelled_at is null))), '[]'));
end $$;

create or replace function public.finance_bill_add(p_vendor text, p_kind text, p_bill_no text, p_billed date, p_due date, p_month date, p_amount numeric, p_gst numeric,
  p_business text, p_campus uuid, p_entity uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v uuid;
begin
  if btrim(coalesce(p_vendor, '')) = '' then raise exception 'say who the bill is from'; end if;
  if p_amount is null or p_amount <= 0 or p_amount = 'NaN' then raise exception 'the bill needs an amount above zero'; end if;
  if coalesce(p_gst, 0) < 0 or p_gst = 'NaN' or coalesce(p_gst, 0) >= p_amount then raise exception 'the GST in a bill is less than its total'; end if;
  if p_billed is null or p_due is null or p_month is null then raise exception 'the bill needs its date, the day it is due and the month it is for'; end if;
  if not coalesce((select value from config where tenant_id = v_tenant and key = 'finance.bill_kinds'), '["Other"]') ? coalesce(p_kind, '') then raise exception 'choose what the bill is for'; end if;
  if coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'that is not one of the school''s businesses'; end if;
  if p_campus is not null and not exists (select from campus where id = p_campus and tenant_id = v_tenant) then raise exception 'choose the campus'; end if;
  if p_entity is null or not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity the bill is made out to'; end if;
  if btrim(coalesce(p_bill_no, '')) <> '' and exists (select from pii.finance_bill b where b.tenant_id = v_tenant and lower(btrim(b.vendor)) = lower(btrim(p_vendor))
      and lower(btrim(b.bill_no)) = lower(btrim(p_bill_no)) and b.cancelled_at is null
      and extract(year from b.billed_on - interval '3 months') = extract(year from p_billed - interval '3 months')) then
    raise exception 'that vendor''s bill number is already entered';
  end if;
  -- a bill with no number, such as rent: the same one twice for a month is a slip
  perform pg_advisory_xact_lock(hashtextextended('finance_bill:' || v_tenant, 0));
  if btrim(coalesce(p_bill_no, '')) = '' and exists (select from pii.finance_bill b where b.tenant_id = v_tenant and b.bill_no is null and b.cancelled_at is null
      and lower(btrim(b.vendor)) = lower(btrim(p_vendor)) and b.kind = p_kind and b.for_month = date_trunc('month', p_month)::date and b.amount = p_amount
      and b.business = p_business and (b.campus_id, b.entity_id) is not distinct from (p_campus, p_entity)) then
    raise exception 'the same bill is already entered for that month: if it is another one, give it a bill number';
  end if;
  insert into pii.finance_bill (tenant_id, vendor, kind, bill_no, billed_on, due_on, for_month, amount, gst_amount, business, campus_id, entity_id, note, entered_by)
  values (v_tenant, btrim(p_vendor), p_kind, nullif(btrim(coalesce(p_bill_no, '')), ''), p_billed, p_due, date_trunc('month', p_month)::date, p_amount, coalesce(p_gst, 0),
          p_business, p_campus, p_entity, nullif(btrim(coalesce(p_note, '')), ''), v_me)
  returning id into v;
  return v;
end $$;

-- A bill paid, whole, on one day. Tax kept back (TDS) only while the entity's TDS switch is on for that month.
create or replace function public.finance_bill_pay(p_id uuid, p_on date, p_ref text, p_tds numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); b pii.finance_bill;
begin
  select * into b from pii.finance_bill where id = p_id and tenant_id = v_tenant for update;
  if not found then raise exception 'that bill was not found'; end if;
  if p_on is null or p_on > coalesce(internal.school_day(v_tenant, now()), current_date) then raise exception 'say the day it was paid: today or before'; end if;
  if btrim(coalesce(p_ref, '')) = '' then raise exception 'say the bank reference, or cash'; end if;
  if coalesce(p_tds, 0) < 0 or p_tds = 'NaN' or coalesce(p_tds, 0) >= b.amount then raise exception 'the tax kept back is less than the bill'; end if;
  if coalesce(p_tds, 0) > 0 and not internal.finance_on(b.entity_id, 'tds', date_trunc('month', p_on)::date) then
    raise exception 'TDS is off for that entity: turn it on in Finance setup first';
  end if;
  update pii.finance_bill set paid_on = p_on, paid_ref = btrim(p_ref), tds_amount = coalesce(p_tds, 0), paid_by = v_me where id = p_id;
end $$;

create or replace function public.finance_bill_cancel(p_id uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder();
begin
  if btrim(coalesce(p_why, '')) = '' then raise exception 'say why the bill is cancelled'; end if;
  update pii.finance_bill set cancelled_at = now(), cancelled_by = v_me, cancelled_why = btrim(p_why) where id = p_id and tenant_id = public.my_tenant();
  if not found then raise exception 'that bill was not found'; end if;
end $$;

-- What each business earned and cost from one month to another, both counted, for one entity or all (null). A year's instalments, and the sibling and
-- pay-in-full benefits on them, are earned evenly over the plan's months, to the paisa; a service in its month; the rest the month it falls due. A
-- reversal undoes its charge in the same months. A line with no entity yet is counted only in "all", as `unsaid`.
create or replace function public.finance_pnl_get(p_from date, p_to date, p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_from date; v_to date;
begin
  perform internal.finance_founder();
  if p_from is null or p_to is null or p_to < p_from or p_to >= p_from + interval '3 years' then raise exception 'choose the months'; end if;
  v_from := date_trunc('month', p_from)::date;
  v_to := date_trunc('month', p_to)::date;
  return coalesce((
    with tag as (
      select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t where t.tenant_id = v_tenant order by t.charge_id, t.expense_id, t.seq desc
    ), charge as (
      -- each charge read as what it is: a reversal as the charge it undoes
      select c.amount, t.business, t.entity_id, o.kind, o.benefit, o.kind = 'instalment' or coalesce(o.benefit in ('sibling', 'pay_in_full'), false) as yearly,
             date_trunc('month', coalesce(o.service_month, o.due_on))::date as month,
             date_trunc('month', f.starts_on)::date as first,
             (extract(year from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) * 12
              + extract(month from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) + 1)::int as months
      from fee_charge c join fee_charge o on o.id = coalesce(c.reverses, c.id) join tag t on t.charge_id = o.id join fee_plan f on f.id = o.plan_id
      where c.tenant_id = v_tenant
    ), line as (
      select 'income' as side, case when c.kind = 'instalment' then 'Tuition' when c.kind = 'one_time' then 'Admission and one-time fees' when c.kind = 'late_fee' then 'Late fees'
                                    when c.kind = 'benefit' then 'Discounts' else 'Monthly services' end as what,
             c.business, c.entity_id, case when c.yearly then round(c.amount * k.upto / c.months, 2) - round(c.amount * k.before / c.months, 2) else c.amount end as amount
      from charge c
      cross join lateral (select extract(year from age(v_from, c.first)) * 12 + extract(month from age(v_from, c.first)) as a,
                                 extract(year from age(v_to, c.first)) * 12 + extract(month from age(v_to, c.first)) + 1 as z) d
      cross join lateral (select least(greatest(d.a, 0), c.months) as before, least(greatest(d.z, 0), c.months) as upto) k
      where case when c.yearly then k.upto > k.before else c.month between v_from and v_to end
      union all
      select 'cost', b.kind, b.business, b.entity_id, b.amount from pii.finance_bill b
      where b.tenant_id = v_tenant and b.cancelled_at is null and b.for_month between v_from and v_to
      union all
      select 'cost', 'Claims: ' || e.category, t.business, t.entity_id, e.amount from expense e join tag t on t.expense_id = e.id
      where e.tenant_id = v_tenant and internal.finance_claim_stands(e) and date_trunc('month', e.spent_on)::date between v_from and v_to
    ), total as (
      select side, what, business, sum(amount) as amount, coalesce(sum(amount) filter (where entity_id is null), 0) as unsaid
      from line where p_entity is null or entity_id = p_entity group by side, what, business having sum(amount) <> 0
    )
    select jsonb_agg(to_jsonb(x) order by x.side desc, x.what, x.business) from total x), '[]');
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.finance_bill_kept(), internal.finance_on(uuid, text, date), public.finance_bills_get(date),
  public.finance_bill_add(text, text, text, date, date, date, numeric, numeric, text, uuid, uuid, text), public.finance_bill_pay(uuid, date, text, numeric),
  public.finance_bill_cancel(uuid, text), public.finance_pnl_get(date, date, uuid) from public;
revoke all on pii.finance_bill from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.finance_bill from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_bills_get(date), public.finance_bill_add(text, text, text, date, date, date, numeric, numeric, text, uuid, uuid, text),
      public.finance_bill_pay(uuid, date, text, numeric), public.finance_bill_cancel(uuid, text), public.finance_pnl_get(date, date, uuid) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'finance_bill', null, null, null, 'school_wide', 'vendor bills and rent, with the business and entity that bears each; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
