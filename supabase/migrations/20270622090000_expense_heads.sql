-- One list of what money is spent on, in the levels of the profit and loss (ADR 0306; Nimish, 29 Dec 2026: "let's have like a proper view around gross
-- profit of CM1, CM2, EBITDAs, PAT ... a well-defined structure across P&L, balance sheets, everything").
--
--   * `finance.heads` (a setting) replaces `finance.bill_kinds`: every bill kind, claim category and salary stands under one head, and each head has a level.
--     Staff see no change on the claim form. "Other" is gone from bills; "Internet & software" is now two, as one is a utility and one is not.
--   * A salary says what the work is: teaching, running a campus, or the office. It is copied to the payslip, so a closed month keeps what it said.
--   * `finance_pnl_get` gives each line its head and level. Its lines, names and amounts are what they were. A name under no head is a cost all the same.
--   * The accountant's file puts things bought to keep under Fixed Assets and advances under Loans & Advances, not under expenses.
--
-- Live had no bill, claim or salary on 29 Dec 2026, so nothing is renamed. Written to run twice.

insert into config (tenant_id, key, value, description)
select id, 'finance.heads', '[{"head": "Teachers", "level": "teaching", "salary": ["teaching"]}, {"head": "Teaching materials", "level": "children", "kinds": ["Books & materials"], "claims": ["Books, kits & curriculum", "Stationery & art supplies", "Teaching & activity materials (TLM)", "Printing & copying"]}, {"head": "Food", "level": "children", "kinds": ["Food & catering"]}, {"head": "Buses", "level": "children", "kinds": ["Transport & fuel"]}, {"head": "Events", "level": "children", "kinds": ["Events & trips"], "claims": ["Events & celebrations"]}, {"head": "Rent", "level": "campus", "kinds": ["Rent"]}, {"head": "Utilities", "level": "campus", "kinds": ["Electricity & water", "Internet & phone"], "claims": ["Utilities & services"]}, {"head": "Housekeeping and security", "level": "campus", "kinds": ["Housekeeping & security"], "claims": ["Housekeeping & hygiene"]}, {"head": "Repairs", "level": "campus", "kinds": ["Repairs & maintenance"], "claims": ["Repairs & maintenance"]}, {"head": "Campus staff", "level": "campus", "salary": ["campus"], "claims": ["Staff payments & uniforms", "Staff welfare & hospitality"]}, {"head": "Local travel and deliveries", "level": "campus", "claims": ["Local transport & logistics"]}, {"head": "Office staff", "level": "central", "salary": ["central"]}, {"head": "Marketing and admissions", "level": "central", "kinds": ["Marketing"], "claims": ["Marketing & admissions"]}, {"head": "Software", "level": "central", "kinds": ["Software"]}, {"head": "Professional fees", "level": "central", "kinds": ["Professional fees"]}, {"head": "Insurance, rates and taxes", "level": "central", "kinds": ["Insurance & taxes"]}, {"head": "Bank charges", "level": "central", "kinds": ["Bank charges"]}, {"head": "Depreciation", "level": "depreciation"}, {"head": "Interest", "level": "interest", "kinds": ["Loan interest"]}, {"head": "Income tax", "level": "tax"}, {"head": "Furniture, computers and equipment", "level": "asset", "kinds": ["Furniture & equipment"], "claims": ["Furniture, equipment & IT (capex)"]}, {"head": "Advances to staff", "level": "advance", "claims": ["Advances & adjustments"]}]'::jsonb, 'The one list of what money is spent on (ADR 0306), in the order the profit and loss shows it. Each head has a level: children and teaching come off income before gross profit (CM1), campus before CM2, central before EBITDA, then depreciation, interest and tax; asset is something bought to keep and advance is money still owed back, neither a cost. `kinds` are what a founder picks on a bill, `claims` the categories of a staff claim (money.categories), `salary` the kind of work a salary is for. A name under no head shows on the profit and loss as Not sorted yet.' from tenant
on conflict (tenant_id, key) do nothing;
delete from config where key = 'finance.bill_kinds';

alter table pii.salary add column if not exists level text check (level in ('teaching', 'campus', 'central'));
alter table pii.payslip add column if not exists level text check (level in ('teaching', 'campus', 'central'));
comment on column pii.salary.level is 'What the work is (ADR 0306): teaching, running a campus, or the office. Null: not said, shown as Not sorted yet.';
comment on column pii.payslip.level is 'The salary''s level when the payslip was made; a closed payslip keeps it.';

-- every name a cost can carry, with its head. A name listed twice counts under the first, so no cost is ever doubled.
create or replace function internal.finance_heads(p_tenant uuid) returns table (list text, name text, head text, level text, ord int, nth int)
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (l.list, n.name) l.list, n.name, h.v ->> 'head', h.v ->> 'level', h.ord::int, n.nth::int
  from config c cross join lateral jsonb_array_elements(c.value) with ordinality h(v, ord)
  cross join unnest(array['kinds', 'claims', 'salary']) l(list)
  cross join lateral jsonb_array_elements_text(coalesce(h.v -> l.list, '[]')) with ordinality n(name, nth)
  where c.tenant_id = p_tenant and c.key = 'finance.heads'
  order by l.list, n.name, h.ord, n.nth
$$;

create or replace function public.finance_bill_add(p_vendor text, p_kind text, p_bill_no text, p_billed date, p_due date, p_month date, p_amount numeric, p_gst numeric, p_business text, p_campus uuid, p_entity uuid, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v uuid;
begin
  if btrim(coalesce(p_vendor, '')) = '' then raise exception 'say who the bill is from'; end if;
  if p_amount is null or p_amount <= 0 or p_amount = 'NaN' then raise exception 'the bill needs an amount above zero'; end if;
  if coalesce(p_gst, 0) < 0 or p_gst = 'NaN' or coalesce(p_gst, 0) >= p_amount then raise exception 'the GST in a bill is less than its total'; end if;
  if p_billed is null or p_due is null or p_month is null then raise exception 'the bill needs its date, the day it is due and the month it is for'; end if;
  if not exists (select from internal.finance_heads(v_tenant) h where h.list = 'kinds' and h.name = p_kind) then raise exception 'choose what the bill is for'; end if;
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

create or replace function public.finance_bills_get(p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_from date;
begin
  perform internal.finance_founder();
  v_today := internal.school_day(v_tenant, now());
  v_from := date_trunc('month', coalesce(p_month, v_today))::date;
  return jsonb_build_object(
    'month', to_char(v_from, 'YYYY-MM'), 'today', v_today,
    'kinds', coalesce((select jsonb_agg(h.name order by h.ord, h.nth) from internal.finance_heads(v_tenant) h where h.list = 'kinds'), '[]'),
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

drop function if exists public.finance_salary_set(uuid, date, numeric, text, uuid, uuid, text);
create or replace function public.finance_salary_set(p_staff uuid, p_from date, p_monthly numeric, p_business text, p_campus uuid, p_entity uuid, p_why text, p_level text default null)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_from date := date_trunc('month', p_from)::date; m date;
begin
  if not exists (select from staff where id = p_staff and tenant_id = v_tenant) then raise exception 'that member of staff was not found'; end if;
  if v_from is null then raise exception 'choose the month it starts'; end if;
  if p_monthly is null or p_monthly < 0 or p_monthly = 'NaN' then raise exception 'say the salary a month, or 0 when it stops'; end if;
  if coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'that is not one of the school''s businesses'; end if;
  if p_level is not null and p_level not in ('teaching', 'campus', 'central') then raise exception 'say what their work is: teaching, running a campus, or the office'; end if;
  if p_campus is not null and not exists (select from campus where id = p_campus and tenant_id = v_tenant) then raise exception 'choose the campus'; end if;
  if p_entity is null or not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity that employs them'; end if;
  if btrim(coalesce(p_why, '')) = '' then raise exception 'say why: the letter or the review it follows'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_pay:' || v_tenant, 0));
  if exists (select from pii.payslip where staff_id = p_staff and month >= v_from and closed_at is not null) then
    raise exception 'their pay is already closed for that month: choose a later one';
  end if;
  insert into pii.salary (tenant_id, staff_id, from_month, monthly, business, level, campus_id, entity_id, why, set_by)
  values (v_tenant, p_staff, v_from, p_monthly, p_business, p_level, p_campus, p_entity, btrim(p_why), v_me);
  for m in select distinct month from pii.payslip where tenant_id = v_tenant and closed_at is null and month >= v_from loop
    perform internal.finance_pay_fill(v_tenant, m);
  end loop;
end $$;

create or replace function internal.finance_pay_fill(p_tenant uuid, p_month date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
begin
  -- a lower salary under what was typed on an open payslip: said in words, with no figure in it
  if exists (select from pii.payslip p
             join lateral (select s.monthly, s.entity_id from pii.salary s where s.staff_id = p.staff_id and s.from_month <= p_month order by s.from_month desc, s.seq desc limit 1) n on true
             where p.tenant_id = p_tenant and p.month = p_month and p.closed_at is null and n.monthly > 0
               and round(n.monthly * (p.days - p.unpaid_days) / p.days, 2) + p.extra < case when p.entity_id = n.entity_id then p.kept else 0 end) then
    raise exception 'an open payslip of % would fall below zero: change its extra or what is kept back first', to_char(p_month, 'FMMonth YYYY');
  end if;
  with now_paid as (
    select distinct on (s.staff_id) s.* from pii.salary s where s.tenant_id = p_tenant and s.from_month <= p_month order by s.staff_id, s.from_month desc, s.seq desc
  ), gone as (
    delete from pii.payslip p where p.tenant_id = p_tenant and p.month = p_month and p.closed_at is null
      and not exists (select from now_paid n where n.staff_id = p.staff_id and n.monthly > 0)
  )
  insert into pii.payslip as p (tenant_id, staff_id, month, entity_id, business, level, campus_id, monthly, days)
  select p_tenant, n.staff_id, p_month, n.entity_id, n.business, n.level, n.campus_id, n.monthly, extract(day from p_month + interval '1 month' - interval '1 day')::int
  from now_paid n where n.monthly > 0
  on conflict (staff_id, month) do update set entity_id = excluded.entity_id, business = excluded.business, level = excluded.level, campus_id = excluded.campus_id, monthly = excluded.monthly,
    pf = case when p.entity_id = excluded.entity_id then p.pf else 0 end, esi = case when p.entity_id = excluded.entity_id then p.esi else 0 end,
    pt = case when p.entity_id = excluded.entity_id then p.pt else 0 end, lwf = case when p.entity_id = excluded.entity_id then p.lwf else 0 end,
    tds = case when p.entity_id = excluded.entity_id then p.tds else 0 end,
    employer_pf = case when p.entity_id = excluded.entity_id then p.employer_pf else 0 end,
    employer_esi = case when p.entity_id = excluded.entity_id then p.employer_esi else 0 end,
    employer_lwf = case when p.entity_id = excluded.entity_id then p.employer_lwf else 0 end
  where p.closed_at is null
    and (p.entity_id, p.business, p.level, p.campus_id, p.monthly) is distinct from (excluded.entity_id, excluded.business, excluded.level, excluded.campus_id, excluded.monthly);
end $$;

create or replace function public.finance_pay_get(p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_month date;
begin
  perform internal.finance_founder();
  v_today := internal.school_day(v_tenant, now());
  v_month := date_trunc('month', coalesce(p_month, v_today))::date;
  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'), 'today', v_today,
    'on', coalesce((select jsonb_object_agg(e.id, (select coalesce(jsonb_agg(i.item order by i.ord), '[]')
                      from unnest(array['pf', 'esi', 'pt', 'lwf', 'tds']) with ordinality i(item, ord) where internal.finance_on(e.id, i.item, v_month)))
                    from pii.legal_entity e where e.tenant_id = v_tenant), '{}'),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('staff_id', s.id, 'name', p.name, 'role', regexp_replace(r.label, ' \(.*\)$', ''), 'active', s.active, 'monthly', n.monthly, 'since', to_char(n.from_month, 'YYYY-MM'),
                         'business', n.business, 'level', coalesce(n.level, case when n.id is null and r.access_group = 'own_classes' then 'teaching' end), 'campus_id', coalesce(n.campus_id, case when n.id is null then s.campus_id end), 'entity_id', n.entity_id, 'entity', e.name, 'why', n.why,
                         'next_monthly', x.monthly, 'next_from', to_char(x.from_month, 'YYYY-MM')) order by p.name, s.id)
                       from staff s join pii.staff p on p.staff_id = s.id left join role r on r.tenant_id = s.tenant_id and r.code = s.role_code
                       left join lateral (select * from pii.salary y where y.staff_id = s.id and y.from_month <= v_month order by y.from_month desc, y.seq desc limit 1) n on true
                       left join lateral (select * from pii.salary y where y.staff_id = s.id and y.from_month > v_month order by y.from_month, y.seq desc limit 1) x on true
                       left join pii.legal_entity e on e.id = n.entity_id
                       where s.tenant_id = v_tenant and (s.active or n.monthly > 0)), '[]'),
    'slips', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'staff_id', q.staff_id, 'name', p.name, 'active', s.active, 'role', regexp_replace(r.label, ' \(.*\)$', ''), 'entity_id', q.entity_id, 'entity', e.name,
                         'business', q.business, 'campus', k.name, 'monthly', q.monthly, 'days', q.days, 'unpaid_days', q.unpaid_days, 'extra', q.extra, 'extra_why', q.extra_why,
                         'pf', q.pf, 'esi', q.esi, 'pt', q.pt, 'lwf', q.lwf, 'tds', q.tds, 'employer_pf', q.employer_pf, 'employer_esi', q.employer_esi, 'employer_lwf', q.employer_lwf,
                         'pay', q.pay, 'kept', q.kept, 'employer', q.employer, 'claims', q.claims + o.owed, 'net', q.net + o.owed, 'closed', q.closed_at is not null,
                         'paid_on', q.paid_on, 'paid_ref', q.paid_ref) order by e.created_at, e.name, p.name, q.id)
                       from pii.payslip q join pii.staff p on p.staff_id = q.staff_id join staff s on s.id = q.staff_id join pii.legal_entity e on e.id = q.entity_id
                       left join role r on r.tenant_id = s.tenant_id and r.code = s.role_code left join campus k on k.id = q.campus_id
                       cross join lateral (select case when q.closed_at is null and not exists (select from pii.payslip b where b.staff_id = q.staff_id and b.month < q.month and b.closed_at is null)
                                                       then coalesce((select sum(c.amount) from internal.finance_claims_owed(q.staff_id) c), 0) else 0 end as owed) o
                       where q.tenant_id = v_tenant and q.month = v_month), '[]'));
end $$;

create or replace function public.finance_pnl_get(p_from date, p_to date, p_entity uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
                                    when c.kind = 'benefit' then 'Discounts' else 'Monthly services' end as what, null::text as list, null::text as name,
             c.business, c.entity_id, case when c.yearly then round(c.amount * k.upto / c.months, 2) - round(c.amount * k.before / c.months, 2) else c.amount end as amount
      from charge c
      cross join lateral (select extract(year from age(v_from, c.first)) * 12 + extract(month from age(v_from, c.first)) as a,
                                 extract(year from age(v_to, c.first)) * 12 + extract(month from age(v_to, c.first)) + 1 as z) d
      cross join lateral (select least(greatest(d.a, 0), c.months) as before, least(greatest(d.z, 0), c.months) as upto) k
      where case when c.yearly then k.upto > k.before else c.month between v_from and v_to end
      union all
      select 'cost', b.kind, 'kinds', b.kind, b.business, b.entity_id, b.amount from pii.finance_bill b
      where b.tenant_id = v_tenant and b.cancelled_at is null and b.for_month between v_from and v_to
      union all
      select 'cost', 'Claims: ' || e.category, 'claims', e.category, t.business, t.entity_id, e.amount from expense e join tag t on t.expense_id = e.id
      where e.tenant_id = v_tenant and internal.finance_claim_stands(e) and date_trunc('month', e.spent_on)::date between v_from and v_to
      union all
      select 'cost', case k.n when 1 then 'Salaries' else 'Employer''s share of PF, ESI and LWF' end, 'salary', p.level, p.business, p.entity_id, case k.n when 1 then p.pay else p.employer end
      from pii.payslip p cross join (values (1), (2)) k(n)
      where p.tenant_id = v_tenant and p.closed_at is not null and p.month between v_from and v_to
      union all
      -- the tax inside an invoiced fee was never the school's
      select 'income', 'GST in these fees, owed to the government', null, null, i.business, i.entity_id, (i.cgst + i.sgst) * case i.kind when 'invoice' then -1 else 1 end
      from pii.finance_invoice i where i.tenant_id = v_tenant and i.for_month between v_from and v_to
    ), named as (
      -- each cost under its head; a name under no head is said to be so, never left out
      select l.side, l.what, l.business, l.entity_id, l.amount, case when l.side = 'cost' then coalesce(h.head, 'Not sorted yet') else l.what end as head,
             case when l.side = 'cost' then coalesce(h.level, 'central') else 'income' end as level, case when l.side = 'cost' then coalesce(h.ord, 1000) else 0 end as ord
      from line l left join internal.finance_heads(v_tenant) h on h.list = l.list and h.name = l.name
    ), total as (
      select side, head, level, ord, what, business, sum(amount) as amount, coalesce(sum(amount) filter (where entity_id is null), 0) as unsaid
      from named where p_entity is null or entity_id = p_entity group by side, head, level, ord, what, business having sum(amount) <> 0
    )
    select jsonb_agg(to_jsonb(x) order by x.side desc, x.ord, x.what, x.business) from total x), '[]');
end $$;

create or replace function internal.finance_book(p_entity uuid, p_from date, p_to date)
 RETURNS TABLE(key text, dated date, ledger text, grp text, business text, amount numeric, about text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
  with me as (
    select e.*, (select r.id from pii.legal_entity r where r.tenant_id = e.tenant_id and r.takes_fees) as bank_of,
           (p_to + interval '1 month' - interval '1 day')::date as upto
    from pii.legal_entity e where e.id = p_entity
  ), tag as (
    select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t join me on t.tenant_id = me.tenant_id order by t.charge_id, t.expense_id, t.seq desc
  ), month as (
    select m::date as m, (m + interval '1 month' - interval '1 day')::date as last from generate_series(p_from, p_to, interval '1 month') m
  ), fee as (
    select m.m, m.last, l.* from month m
    cross join lateral jsonb_to_recordset(public.finance_pnl_get(m.m, m.m, p_entity)) l(side text, what text, business text, amount numeric) where l.side = 'income'
  ), got as (
    -- money from parents: a payment's split on a day, by the entity that earned it (money for no charge yet is held by the entity it was paid to)
    select s.payment_id, s.on_date, case when p.route = 'cash' then 'Cash' else 'School bank account' end as into_ledger, p.receipt_no, p.reverses is not null as back,
           coalesce(t.entity_id, me.bank_of) as entity, sum(s.amount) as amount
    from pii.finance_split s join me on s.tenant_id = me.tenant_id join fee_payment p on p.id = s.payment_id left join tag t on t.charge_id = s.charge_id
    where p.route <> 'brought_forward' and s.on_date between p_from and me.upto group by 1, 2, 3, 4, 5, 6 having sum(s.amount) <> 0
  ), claim as (
    select e.id, e.category, e.spent_on, e.paid_on, e.payment_mode, e.payment_ref, e.amount, t.business, t.entity_id,
           (select q.entity_id from pii.payslip q where e.id = any (q.claim_ids)) as payer
    from expense e join tag t on t.expense_id = e.id where internal.finance_claim_stands(e)
  ), slip as (
    select q.*, (q.month + interval '1 month' - interval '1 day')::date as last from pii.payslip q where q.entity_id = p_entity and q.closed_at is not null
  ), line as (
    -- a month's fees: what the profit and loss calls earned
    select 'fees:' || to_char(f.m, 'YYYY-MM') as key, f.last as dated, f.what as ledger, 'Direct Incomes' as grp, f.business, -f.amount as amount, 'Fees earned in ' || to_char(f.m, 'FMMonth YYYY') as about
    from fee f where f.what not like 'GST in %'
    union all
    select 'fees:' || to_char(f.m, 'YYYY-MM'), f.last, 'Fees from parents', 'Sundry Debtors', null, sum(f.amount), 'Fees earned in ' || to_char(f.m, 'FMMonth YYYY')
    from fee f where f.what not like 'GST in %' group by f.m, f.last
    union all
    select 'gst:' || to_char(i.for_month, 'YYYY-MM'), m.last, k.ledger, k.grp, case k.n when 1 then i.business end,
           sum(case i.kind when 'invoice' then 1 else -1 end * case k.n when 1 then i.cgst + i.sgst when 2 then -i.cgst else -i.sgst end), 'GST inside the fees of ' || to_char(i.for_month, 'FMMonth YYYY')
    from pii.finance_invoice i join month m on m.m = i.for_month
    cross join (values (1, 'GST inside fees', 'Direct Incomes'), (2, 'Output CGST', 'Duties & Taxes'), (3, 'Output SGST', 'Duties & Taxes')) k(n, ledger, grp)
    where i.entity_id = p_entity group by i.for_month, m.last, k.n, k.ledger, k.grp, case k.n when 1 then i.business end
    union all
    -- money in, once a founder has said whose bank it reaches: that entity owes the other its share
    select 'receipt:' || g.payment_id || ':' || g.on_date, g.on_date, k.ledger, k.grp, null, k.amount,
           case when g.back then 'Money given back or a payment corrected' else 'Fees received' end || coalesce(', receipt ' || g.receipt_no, '')
    from got g cross join me join pii.legal_entity bank on bank.id = me.bank_of join pii.legal_entity earns on earns.id = g.entity
    cross join lateral (
      select case when me.id = me.bank_of then g.into_ledger else 'Current account: ' || bank.name end, case when me.id <> me.bank_of then 'Loans & Advances (Asset)' when g.into_ledger = 'Cash' then 'Cash-in-Hand' else 'Bank Accounts' end, g.amount
      union all
      select case when g.entity = me.id then 'Fees from parents' else 'Current account: ' || earns.name end, case when g.entity = me.id then 'Sundry Debtors' else 'Loans & Advances (Asset)' end, -g.amount
    ) k(ledger, grp, amount)
    where me.id in (me.bank_of, g.entity)
    union all
    -- bills, in the month they are for; then paid, less the tax kept back
    select 'bill:' || b.id, case when date_trunc('month', b.billed_on) = b.for_month then b.billed_on else m.last end, k.ledger, k.grp, case k.n when 1 then b.business end, k.amount, 'Bill' || coalesce(' ' || b.bill_no, '') || ' of ' || to_char(b.billed_on, 'FMDD Mon YYYY')
    from pii.finance_bill b join month m on m.m = b.for_month left join internal.finance_heads(b.tenant_id) h on h.list = 'kinds' and h.name = b.kind
    cross join lateral (values (1, b.kind, case h.level when 'asset' then 'Fixed Assets' when 'advance' then 'Loans & Advances (Asset)' else 'Indirect Expenses' end, b.amount), (2, btrim(b.vendor), 'Sundry Creditors', -b.amount)) k(n, ledger, grp, amount)
    where b.entity_id = p_entity and b.cancelled_at is null
    union all
    select 'bill-paid:' || b.id, b.paid_on, k.ledger, k.grp, null, k.amount, 'Bill' || coalesce(' ' || b.bill_no, '') || ' paid' || internal.finance_ref(b.paid_ref)
    from pii.finance_bill b cross join me
    cross join lateral (values (btrim(b.vendor), 'Sundry Creditors', b.amount), (case when b.paid_ref ilike '%cash%' then 'Cash' else 'School bank account' end, case when b.paid_ref ilike '%cash%' then 'Cash-in-Hand' else 'Bank Accounts' end, b.tds_amount - b.amount), ('TDS to pay', 'Duties & Taxes', -b.tds_amount)) k(ledger, grp, amount)
    where b.entity_id = p_entity and b.cancelled_at is null and b.paid_on between p_from and me.upto
    union all
    -- staff claims, on the day the money was spent; then paid, by the entity that paid them
    select 'claim:' || c.id, c.spent_on, k.ledger, k.grp, case k.n when 1 then c.business end, k.amount, 'Staff claim'
    from claim c cross join me left join internal.finance_heads(me.tenant_id) h on h.list = 'claims' and h.name = c.category
    cross join lateral (values (1, 'Claims: ' || c.category, case h.level when 'asset' then 'Fixed Assets' when 'advance' then 'Loans & Advances (Asset)' else 'Indirect Expenses' end, c.amount), (2, 'Staff claims to pay', 'Current Liabilities', -c.amount)) k(n, ledger, grp, amount)
    where c.entity_id = me.id and c.spent_on between p_from and me.upto
    union all
    select 'claim-paid:' || c.id, c.paid_on, k.ledger, k.grp, null, k.amount, 'Staff claim paid' || internal.finance_ref(c.payment_ref)
    from claim c cross join me join pii.legal_entity bears on bears.id = c.entity_id join pii.legal_entity pays on pays.id = coalesce(c.payer, c.entity_id)
    cross join lateral (
      select case when bears.id = me.id then 'Staff claims to pay' else 'Current account: ' || bears.name end, case when bears.id = me.id then 'Current Liabilities' else 'Loans & Advances (Asset)' end, c.amount
      union all
      select case when pays.id <> me.id then 'Current account: ' || pays.name when c.payment_mode ilike 'cash' then 'Cash' else 'School bank account' end,
             case when pays.id <> me.id then 'Loans & Advances (Asset)' when c.payment_mode ilike 'cash' then 'Cash-in-Hand' else 'Bank Accounts' end, -c.amount
    ) k(ledger, grp, amount)
    where me.id in (bears.id, pays.id) and c.paid_on between p_from and me.upto
    union all
    -- a month's closed pay as one entry; then paid, one entry a bank reference
    select 'pay:' || to_char(q.month, 'YYYY-MM'), q.last, k.ledger, k.grp, case when k.cost then q.business end, sum(k.amount), 'Pay of ' || to_char(q.month, 'FMMonth YYYY')
    from slip q join month m on m.m = q.month
    cross join lateral (values ('Salaries', 'Indirect Expenses', true, q.pay), ('Employer''s share of PF, ESI and LWF', 'Indirect Expenses', true, q.employer),
      ('PF to pay', 'Current Liabilities', false, -q.pf - q.employer_pf), ('ESI to pay', 'Current Liabilities', false, -q.esi - q.employer_esi), ('Professional tax to pay', 'Current Liabilities', false, -q.pt),
      ('LWF to pay', 'Current Liabilities', false, -q.lwf - q.employer_lwf), ('TDS to pay', 'Duties & Taxes', false, -q.tds), ('Salaries to pay', 'Current Liabilities', false, q.kept - q.pay)) k(ledger, grp, cost, amount)
    group by q.month, q.last, k.ledger, k.grp, case when k.cost then q.business end
    union all
    select 'pay-paid:' || q.paid_on || ':' || md5(q.paid_ref), q.paid_on, k.ledger, k.grp, null, sum(k.amount), 'Salaries paid' || internal.finance_ref(q.paid_ref)
    from slip q cross join me cross join lateral (values ('Salaries to pay', 'Current Liabilities', q.pay - q.kept), ('School bank account', 'Bank Accounts', q.kept - q.pay)) k(ledger, grp, amount)
    where q.paid_on between p_from and me.upto group by q.paid_on, q.paid_ref, k.ledger, k.grp
  )
  select l.key, l.dated, l.ledger, l.grp, l.business, sum(l.amount), l.about from line l group by l.key, l.dated, l.ledger, l.grp, l.business, l.about having sum(l.amount) <> 0
$$;

revoke all on function internal.finance_heads(uuid), public.finance_salary_set(uuid, date, numeric, text, uuid, uuid, text, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_salary_set(uuid, date, numeric, text, uuid, uuid, text, text) to app_web;
  end if;
end $$;

select internal.apply_conventions();
