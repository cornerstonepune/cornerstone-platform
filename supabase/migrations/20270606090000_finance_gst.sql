-- GST invoices and credit notes, off until a founder turns GST on (ADR 0285; Nimish, 22 Dec 2026: "build a fully compliant stuff with all these
-- things as switch on/off - incl. gst etc."; the plan's step 5).
--
--   * `pii.finance_invoice`: one tax invoice for one charge, or the credit note that undoes one, exactly as it was issued: names, address, GSTIN,
--     code, rate and tax are kept on the row, numbered without a gap in each entity's own series each accounting year, and never changed.
--   * The tax is inside the fee: the family is charged what it was charged before, and the invoice says how much of it is tax.
--   * Nothing issues by itself. A charge waits for an invoice only when its business is under GST and its entity's GST switch is on for the
--     charge's month; a founder looks at what is waiting and issues it. Every switch is off today, so nothing waits.
--
-- Only an owner's doors read or write it. No fee, balance, receipt or parent's page changes. ADDITIVE ONLY. Written to run twice.

-- what an invoice needs that the setup does not say yet: the entity's registered address and its number series, a business's service code and rate
alter table pii.legal_entity add column if not exists gst_address text;
alter table pii.legal_entity add column if not exists invoice_prefix text;
alter table pii.finance_business add column if not exists gst_sac text;
alter table pii.finance_business add column if not exists gst_rate numeric(5, 2);
do $$ begin
  if not exists (select from pg_constraint where conname = 'legal_entity_invoice_check') then
    alter table pii.legal_entity add constraint legal_entity_invoice_check check (
      (gst_address is null or (btrim(gst_address) <> '' and length(gst_address) <= 300)) and (invoice_prefix is null or invoice_prefix ~ '^[A-Z]{1,4}$'));
  end if;
  if not exists (select from pg_constraint where conname = 'finance_business_gst_check') then
    alter table pii.finance_business add constraint finance_business_gst_check check (
      (gst_sac is null) = (gst_rate is null) and (gst_sac is null or gst_sac ~ '^99[0-9]{2,4}$') and (gst_rate is null or (gst_rate > 0 and gst_rate <= 40)));
  end if;
end $$;
create unique index if not exists legal_entity_prefix on pii.legal_entity (tenant_id, invoice_prefix) where invoice_prefix is not null;

create table if not exists pii.finance_invoice (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  entity_id      uuid not null references pii.legal_entity(id),
  kind           text not null check (kind in ('invoice', 'credit')),
  fy             text not null check (fy ~ '^[0-9]{2}-[0-9]{2}$'),
  seq            integer not null check (seq between 1 and 9999),
  number         text not null check (length(number) <= 16),
  issued_on      date not null,
  for_month      date not null check (for_month = date_trunc('month', for_month)::date),
  charge_id      uuid not null references fee_charge(id),
  against_id     uuid unique references pii.finance_invoice(id),
  family_id      uuid not null references family(id),
  child_id       uuid references child(id),
  business       text not null check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  entity_name    text not null,
  entity_address text not null,
  gstin          text not null,
  bill_to        text not null,
  child_name     text,
  what           text not null,
  sac            text not null,
  rate           numeric(5, 2) not null check (rate > 0),
  taxable        numeric(12, 2) not null check (taxable > 0),
  cgst           numeric(12, 2) not null check (cgst >= 0),
  sgst           numeric(12, 2) not null,
  total          numeric(12, 2) not null,
  why            text check (why is null or (btrim(why) <> '' and length(why) <= 200)),
  issued_by      uuid not null references staff(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (entity_id, kind, fy, seq),
  check (cgst = sgst and total = taxable + cgst + sgst),
  check ((kind = 'credit') = (against_id is not null) and (kind = 'credit') = (why is not null))
);
create index if not exists finance_invoice_charge on pii.finance_invoice (charge_id);
create index if not exists finance_invoice_day on pii.finance_invoice (tenant_id, issued_on);
create index if not exists finance_invoice_month on pii.finance_invoice (tenant_id, for_month);

create or replace function internal.finance_invoice_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' and not exists (select from tenant where id = old.tenant_id) then return old; end if;
  raise exception 'an invoice is never changed: undo it with a credit note';
end $$;
drop trigger if exists finance_invoice_kept on pii.finance_invoice;
create trigger finance_invoice_kept before update or delete on pii.finance_invoice for each row execute function internal.finance_invoice_kept();

-- A charge with a standing invoice stays with the business and entity that issued it. While invoices are being issued a move is refused, not kept
-- waiting: it holds the charge's row, which the issue needs.
create or replace function internal.finance_tag_invoiced() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not pg_try_advisory_xact_lock(hashtextextended('finance_invoice:' || new.tenant_id, 0)) then
    raise exception 'invoices are being issued just now: try again in a moment';
  end if;
  if exists (select from pii.finance_invoice i where i.charge_id = new.charge_id and i.kind = 'invoice'
             and not exists (select from pii.finance_invoice c where c.against_id = i.id)
             and (i.business, i.entity_id) is distinct from (new.business, new.entity_id)) then
    raise exception 'that charge has a GST invoice: undo the invoice with a credit note first';
  end if;
  return new;
end $$;
drop trigger if exists finance_tag_invoiced on pii.finance_tag;
create trigger finance_tag_invoiced before insert on pii.finance_tag
  for each row when (new.charge_id is not null and new.set_by is not null) execute function internal.finance_tag_invoiced();

-- What waits: a tax invoice for each standing taxable charge up to a month that has none, and a credit note for each invoice whose charge was
-- reversed. `problem`: why one cannot be issued yet (null: it can).
create or replace function internal.finance_invoice_waiting(p_tenant uuid, p_month date)
returns table (kind text, charge_id uuid, against_id uuid, entity_id uuid, family_id uuid, child_id uuid, business text, for_month date, what text, sac text, rate numeric,
               taxable numeric, tax_each numeric, total numeric, problem text)
language sql stable security definer set search_path = public, pg_temp as $$
  with charge as (
    select c.*, date_trunc('month', coalesce(c.service_month, c.due_on))::date as month, t.business, t.entity_id
    from fee_charge c
    join lateral (select x.business, x.entity_id from pii.finance_tag x where x.charge_id = c.id order by x.seq desc limit 1) t on true
    where c.tenant_id = p_tenant and c.amount > 0 and c.reverses is null and not exists (select from fee_charge r where r.reverses = c.id)
  )
  select 'invoice', c.id, null::uuid, c.entity_id, c.family_id, c.child_id, c.business, c.month, c.label, b.gst_sac, b.gst_rate, c.amount - 2 * x.tax, x.tax, c.amount,
         case when b.gst_rate is null then 'rate'
              when e.gst_address is null or e.invoice_prefix is null then 'entity'
              -- GST starts in a month to come: nothing is dated before it does
              when c.month > d.now and not internal.finance_on(c.entity_id, 'gst', d.now) then 'early'
              -- a discount is a line of its own, which no invoice takes off yet
              when exists (select from fee_charge k join lateral (select y.business from pii.finance_tag y where y.charge_id = k.id order by y.seq desc limit 1) kt on kt.business = c.business
                           where k.kind = 'benefit' and k.plan_id = c.plan_id and k.child_id = c.child_id and not exists (select from fee_charge r where r.reverses = k.id)) then 'discount'
              -- from Rs 50,000 the rule wants the parent's address, which the school does not hold
              when c.amount - 2 * x.tax >= 50000 then 'address' end
  from charge c
  join pii.finance_business b on b.tenant_id = p_tenant and b.code = c.business and b.gst_taxable
  join pii.legal_entity e on e.id = c.entity_id
  cross join lateral (select date_trunc('month', coalesce(internal.school_day(p_tenant, now()), current_date))::date as now) d
  cross join lateral (select round(c.amount * b.gst_rate / (200 + 2 * b.gst_rate), 2) as tax) x
  where c.month <= p_month and internal.finance_on(c.entity_id, 'gst', c.month)
    and not exists (select from pii.finance_invoice i where i.charge_id = c.id and i.kind = 'invoice' and not exists (select from pii.finance_invoice n where n.against_id = i.id))
  union all
  select 'credit', i.charge_id, i.id, i.entity_id, i.family_id, i.child_id, i.business, i.for_month, i.what, i.sac, i.rate, i.taxable, i.cgst, i.total, null
  from pii.finance_invoice i
  where i.tenant_id = p_tenant and i.kind = 'invoice' and exists (select from fee_charge r where r.reverses = i.charge_id)
    and not exists (select from pii.finance_invoice n where n.against_id = i.id)
$$;

-- An entity's GSTIN this month: the number its GST switch was turned on with, or null while it is off.
create or replace function internal.finance_gstin(p_entity uuid, p_month date) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when s.is_on then upper(btrim(s.registration_no)) end
  from pii.finance_switch s where s.entity_id = p_entity and s.item = 'gst' and s.from_month <= p_month order by s.from_month desc, s.created_at desc limit 1
$$;

-- The credit note that undoes an invoice, whole, in its entity's own series.
create or replace function internal.finance_credit(p_invoice uuid, p_why text, p_me uuid, p_day date) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into pii.finance_invoice (tenant_id, entity_id, kind, fy, seq, number, issued_on, for_month, charge_id, against_id, family_id, child_id, business,
    entity_name, entity_address, gstin, bill_to, child_name, what, sac, rate, taxable, cgst, sgst, total, why, issued_by)
  select i.tenant_id, i.entity_id, 'credit', y.fy, n.seq, split_part(i.number, '/', 1) || '/' || y.fy || '/C' || to_char(n.seq, 'FM0000'), p_day, i.for_month, i.charge_id, i.id,
    i.family_id, i.child_id, i.business, i.entity_name, i.entity_address, i.gstin, i.bill_to, i.child_name, i.what, i.sac, i.rate, i.taxable, i.cgst, i.sgst, i.total, p_why, p_me
  from pii.finance_invoice i
  cross join lateral (select internal.financial_year(p_day) as fy) y
  cross join lateral (select coalesce(max(x.seq), 0) + 1 as seq from pii.finance_invoice x where x.entity_id = i.entity_id and x.kind = 'credit' and x.fy = y.fy) n
  where i.id = p_invoice
$$;

-- ------------------------------------------------------------------ the founders' doors

create or replace function public.finance_gst_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_now date; v_from date;
begin
  perform internal.finance_founder();
  v_today := coalesce(internal.school_day(v_tenant, now()), current_date);
  v_now := date_trunc('month', v_today)::date;
  v_from := date_trunc('month', coalesce(p_month, v_today))::date;
  return jsonb_build_object(
    'month', to_char(v_from, 'YYYY-MM'), 'now', to_char(v_now, 'YYYY-MM'),
    'entities', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'gstin', internal.finance_gstin(e.id, v_now), 'address', e.gst_address, 'prefix', e.invoice_prefix)
                                           order by e.created_at, e.name) from pii.legal_entity e where e.tenant_id = v_tenant), '[]'),
    'businesses', coalesce((select jsonb_agg(jsonb_build_object('code', b.code, 'taxable', b.gst_taxable, 'sac', b.gst_sac, 'rate', b.gst_rate)
                                             order by array_position(array['school', 'daycare', 'clubs', 'transport', 'shared'], b.code))
                            from pii.finance_business b where b.tenant_id = v_tenant), '[]'),
    -- taxable fees no entity will invoice: theirs is not said, or its GST is off, in a month another entity's is on
    'left_out', (select count(*) from fee_charge c
                 join lateral (select x.business, x.entity_id from pii.finance_tag x where x.charge_id = c.id order by x.seq desc limit 1) t on true
                 join pii.finance_business b on b.tenant_id = v_tenant and b.code = t.business and b.gst_taxable
                 cross join lateral (select date_trunc('month', coalesce(c.service_month, c.due_on))::date as month) m
                 where c.tenant_id = v_tenant and c.amount > 0 and c.reverses is null and m.month <= v_from and not exists (select from fee_charge r where r.reverses = c.id)
                   and (t.entity_id is null or not internal.finance_on(t.entity_id, 'gst', m.month))
                   and exists (select from pii.legal_entity e where e.tenant_id = v_tenant and internal.finance_on(e.id, 'gst', m.month))),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'charge_id', w.charge_id, 'entity_id', w.entity_id, 'family_id', w.family_id, 'business', w.business,
                                 'for_month', to_char(w.for_month, 'YYYY-MM'), 'what', w.what, 'rate', w.rate, 'taxable', w.taxable, 'tax', 2 * w.tax_each, 'total', w.total, 'problem', w.problem)
                               order by w.kind desc, w.for_month, w.what, w.charge_id)
                         from internal.finance_invoice_waiting(v_tenant, v_from) w), '[]'),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) - array['tenant_id', 'updated_at', 'created_at', 'issued_by', 'fy']
                                 || jsonb_build_object('for_month', to_char(i.for_month, 'YYYY-MM'), 'who', p.name,
                                      'undone', (select n.number from pii.finance_invoice n where n.against_id = i.id),
                                      'against', (select jsonb_build_object('number', o.number, 'issued_on', o.issued_on) from pii.finance_invoice o where o.id = i.against_id))
                                 order by i.kind desc, i.issued_on desc, i.entity_name, i.seq desc)
                          from pii.finance_invoice i left join pii.staff p on p.staff_id = i.issued_by
                          where i.tenant_id = v_tenant and date_trunc('month', i.issued_on)::date = v_from), '[]'));
end $$;

-- The registered address and the letters an entity's invoice numbers begin with (CT gives CT/27-28/0001). Neither goes to the change log.
create or replace function public.finance_gst_entity_set(p_entity uuid, p_address text, p_prefix text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_address text := btrim(coalesce(p_address, '')); v_prefix text := upper(btrim(coalesce(p_prefix, '')));
begin
  if v_address = '' or length(v_address) > 300 then raise exception 'write the registered address, under 300 letters'; end if;
  if v_prefix !~ '^[A-Z]{1,4}$' then raise exception 'the invoice letters are one to four letters, such as CT'; end if;
  if exists (select from pii.legal_entity where tenant_id = v_tenant and invoice_prefix = v_prefix and id <> p_entity)
     or exists (select from pii.finance_invoice where tenant_id = v_tenant and entity_id <> p_entity and split_part(number, '/', 1) = v_prefix) then raise exception 'another entity uses those letters'; end if;
  update pii.legal_entity set gst_address = v_address, invoice_prefix = v_prefix, updated_at = now() where id = p_entity and tenant_id = v_tenant;
  if not found then raise exception 'choose the legal entity'; end if;
  insert into change_log (tenant_id, table_name, row_id, op, after, staff_id, origin)
  values (v_tenant, 'legal_entity_invoice', p_entity::text, 'update', jsonb_build_object('entity_id', p_entity), v_me, 'staff:' || v_me);
end $$;

-- A business's service code and GST rate, as the accountant gives them. It is used from the next invoice on; one already issued keeps its own.
create or replace function public.finance_gst_business_set(p_code text, p_sac text, p_rate numeric, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_was pii.finance_business; v_sac text := btrim(coalesce(p_sac, ''));
begin
  if v_sac !~ '^99[0-9]{2,4}$' then raise exception 'a service code (SAC) is four to six digits and begins with 99'; end if;
  if p_rate is null or p_rate = 'NaN' or p_rate <= 0 or p_rate > 40 then raise exception 'the GST rate is above zero and not above 40'; end if;
  if btrim(coalesce(p_why, '')) = '' then raise exception 'say who gave the code and rate'; end if;
  select * into v_was from pii.finance_business where tenant_id = v_tenant and code = p_code for update;
  if not found or not v_was.gst_taxable then raise exception 'say in Finance setup that this business is taxable first'; end if;
  if (v_was.gst_sac, v_was.gst_rate) is not distinct from (v_sac, p_rate::numeric(5, 2)) then return; end if;
  update pii.finance_business set gst_sac = v_sac, gst_rate = p_rate, updated_at = now() where tenant_id = v_tenant and code = p_code;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (v_tenant, 'finance_gst_rate', p_code, 'update', jsonb_build_object('sac', v_was.gst_sac, 'rate', v_was.gst_rate), jsonb_build_object('sac', v_sac, 'rate', p_rate::numeric(5, 2)),
          v_me, 'staff:' || v_me, btrim(p_why));
end $$;

-- Issues everything ready for an entity up to a month: tax invoices, and credit notes for charges since reversed, all dated today. `p_count` and
-- `p_tax` are what the founder was shown; if they moved, nothing is issued.
create or replace function public.finance_invoices_issue(p_entity uuid, p_month date, p_count integer, p_tax numeric) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_today date; v_now date; v_fy text; v_gstin text; e pii.legal_entity; w record; v_seq int; v_n int := 0; v_tax numeric := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('finance_invoice:' || v_tenant, 0));
  select * into e from pii.legal_entity where id = p_entity and tenant_id = v_tenant;
  if not found then raise exception 'choose the legal entity'; end if;
  v_today := coalesce(internal.school_day(v_tenant, now()), current_date);
  v_now := date_trunc('month', v_today)::date;
  if p_month is null or date_trunc('month', p_month)::date > v_now + interval '1 month' then raise exception 'an invoice is issued for this month, an earlier one or the next'; end if;
  v_fy := internal.financial_year(v_today);
  for w in select x.*, x.kind = 'credit' as undoes from internal.finance_invoice_waiting(v_tenant, date_trunc('month', p_month)::date) x
           where x.entity_id = p_entity and x.problem is null order by x.kind desc, x.for_month, x.what, x.charge_id loop
    v_n := v_n + 1;
    v_tax := v_tax + case when w.undoes then -2 else 2 end * w.tax_each;
    if w.undoes then
      perform internal.finance_credit(w.against_id, 'The charge was reversed', v_me, v_today);
      continue;
    end if;
    -- today's number, or, once GST is off, the one it had in the fee's month
    v_gstin := coalesce(internal.finance_gstin(p_entity, v_now), internal.finance_gstin(p_entity, w.for_month));
    if coalesce(v_gstin, '') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$' then raise exception 'the GSTIN in Finance setup is not one: fifteen letters and digits, such as 27ABCDE1234F1Z5'; end if;
    select coalesce(max(i.seq), 0) + 1 into v_seq from pii.finance_invoice i where i.entity_id = p_entity and i.kind = 'invoice' and i.fy = v_fy;
    if v_seq > 9999 then raise exception 'this year''s 9999 invoice numbers are used up'; end if;
    insert into pii.finance_invoice (tenant_id, entity_id, kind, fy, seq, number, issued_on, for_month, charge_id, family_id, child_id, business,
      entity_name, entity_address, gstin, bill_to, child_name, what, sac, rate, taxable, cgst, sgst, total, issued_by)
    values (v_tenant, p_entity, 'invoice', v_fy, v_seq, e.invoice_prefix || '/' || v_fy || '/' || to_char(v_seq, 'FM0000'), v_today, w.for_month, w.charge_id, w.family_id, w.child_id, w.business,
      e.name, e.gst_address, v_gstin,
      coalesce((select btrim(pp.first_name || ' ' || pp.last_name) from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = w.family_id order by p.created_at, p.id limit 1),
               'The ' || pii.family_name(w.family_id) || ' family', 'The family'),
      (select btrim(k.first_name || ' ' || k.last_name) from pii.child k where k.child_id = w.child_id),
      w.what, w.sac, w.rate, w.taxable, w.tax_each, w.tax_each, w.total, v_me);
  end loop;
  if v_n = 0 then raise exception 'nothing is ready to issue'; end if;
  -- counted as they were written, so nothing the founder was not shown is ever numbered
  if (v_n, v_tax) is distinct from (p_count, p_tax) then raise exception 'the list changed since you opened it: look again, then issue'; end if;
  return v_n;
end $$;

-- An invoice issued wrongly is undone, whole, by a credit note that says why. Its charge then waits for a new one if it is still taxable.
create or replace function public.finance_invoice_undo(p_id uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant();
begin
  if btrim(coalesce(p_why, '')) = '' or length(btrim(p_why)) > 200 then raise exception 'say why, under 200 letters: it is printed on the credit note'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_invoice:' || v_tenant, 0));
  if not exists (select from pii.finance_invoice where id = p_id and tenant_id = v_tenant and kind = 'invoice') then raise exception 'that invoice was not found'; end if;
  if exists (select from pii.finance_invoice where against_id = p_id) then raise exception 'that invoice already has its credit note'; end if;
  perform internal.finance_credit(p_id, btrim(p_why), v_me, coalesce(internal.school_day(v_tenant, now()), current_date));
end $$;

-- The profit and loss as step 4 left it (20270605090000), with the tax inside an invoiced fee taken out of income.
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
      union all
      select 'cost', case k.n when 1 then 'Salaries' else 'Employer''s share of PF, ESI and LWF' end, p.business, p.entity_id, case k.n when 1 then p.pay else p.employer end
      from pii.payslip p cross join (values (1), (2)) k(n)
      where p.tenant_id = v_tenant and p.closed_at is not null and p.month between v_from and v_to
      union all
      -- the tax inside an invoiced fee was never the school's
      select 'income', 'GST in these fees, owed to the government', i.business, i.entity_id, (i.cgst + i.sgst) * case i.kind when 'invoice' then -1 else 1 end
      from pii.finance_invoice i where i.tenant_id = v_tenant and i.for_month between v_from and v_to
    ), total as (
      select side, what, business, sum(amount) as amount, coalesce(sum(amount) filter (where entity_id is null), 0) as unsaid
      from line where p_entity is null or entity_id = p_entity group by side, what, business having sum(amount) <> 0
    )
    select jsonb_agg(to_jsonb(x) order by x.side desc, x.what, x.business) from total x), '[]');
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.finance_invoice_kept(), internal.finance_tag_invoiced(), internal.finance_invoice_waiting(uuid, date), internal.finance_gstin(uuid, date),
  internal.finance_credit(uuid, text, uuid, date), public.finance_gst_get(date), public.finance_gst_entity_set(uuid, text, text), public.finance_gst_business_set(text, text, numeric, text),
  public.finance_invoices_issue(uuid, date, integer, numeric), public.finance_invoice_undo(uuid, text) from public;
revoke all on pii.finance_invoice from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.finance_invoice from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_gst_get(date), public.finance_gst_entity_set(uuid, text, text), public.finance_gst_business_set(text, text, numeric, text),
      public.finance_invoices_issue(uuid, date, integer, numeric), public.finance_invoice_undo(uuid, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'finance_invoice', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
