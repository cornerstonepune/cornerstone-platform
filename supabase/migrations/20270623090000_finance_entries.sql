-- What is behind each figure of the profit and loss, and shared costs split between the businesses (ADR 0307; Nimish, 29 Dec 2026: "are we very sure that we
-- are able to record everything against a unique identifier?", and "yes go ahead" to the split of shared rent and staff).
--
--   * `internal.finance_lines` is every fee, bill, claim, payslip and GST line of some months, each with the row it comes from. It is the reading
--     `finance_pnl_get` did inside itself, moved out unchanged. The figures and the list behind them are both read from it, so they cannot disagree.
--   * `finance_entries_get` is the list behind one figure: who, what for, its number, when it was paid.
--   * `finance.split` (a setting, written only by `finance_split_set`, kept in change_log) is how a cost marked Shared is split: the campuses' costs by space,
--     people by hours, from a month. Until it is said a shared cost stays in the Shared column.
--
-- ADDITIVE ONLY. Written to run twice.

create or replace function internal.finance_lines(p_tenant uuid, p_from date, p_to date)
returns table (side text, what text, head text, level text, ord int, business text, entity_id uuid, amount numeric, shared boolean, source text, source_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with tag as (
    select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t where t.tenant_id = p_tenant order by t.charge_id, t.expense_id, t.seq desc
  ), charge as (
    -- each charge read as what it is: a reversal as the charge it undoes
    select c.id, c.amount, t.business, t.entity_id, o.kind, o.benefit, o.kind = 'instalment' or coalesce(o.benefit in ('sibling', 'pay_in_full'), false) as yearly,
           date_trunc('month', coalesce(o.service_month, o.due_on))::date as month,
           date_trunc('month', f.starts_on)::date as first,
           (extract(year from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) * 12
            + extract(month from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) + 1)::int as months
    from fee_charge c join fee_charge o on o.id = coalesce(c.reverses, c.id) join tag t on t.charge_id = o.id join fee_plan f on f.id = o.plan_id
    where c.tenant_id = p_tenant
  ), line as (
    select 'income' as side, case when c.kind = 'instalment' then 'Tuition' when c.kind = 'one_time' then 'Admission and one-time fees' when c.kind = 'late_fee' then 'Late fees'
                                  when c.kind = 'benefit' then 'Discounts' else 'Monthly services' end as what, null::text as list, null::text as name, 'charge' as source, c.id as source_id, c.month,
           c.business, c.entity_id, case when c.yearly then round(c.amount * k.upto / c.months, 2) - round(c.amount * k.before / c.months, 2) else c.amount end as amount
    from charge c
    cross join lateral (select extract(year from age(p_from, c.first)) * 12 + extract(month from age(p_from, c.first)) as a,
                               extract(year from age(p_to, c.first)) * 12 + extract(month from age(p_to, c.first)) + 1 as z) d
    cross join lateral (select least(greatest(d.a, 0), c.months) as before, least(greatest(d.z, 0), c.months) as upto) k
    where case when c.yearly then k.upto > k.before else c.month between p_from and p_to end
    union all
    select 'cost', b.kind, 'kinds', b.kind, 'bill', b.id, b.for_month, b.business, b.entity_id, b.amount from pii.finance_bill b
    where b.tenant_id = p_tenant and b.cancelled_at is null and b.for_month between p_from and p_to
    union all
    select 'cost', 'Claims: ' || e.category, 'claims', e.category, 'claim', e.id, date_trunc('month', e.spent_on)::date, t.business, t.entity_id, e.amount from expense e join tag t on t.expense_id = e.id
    where e.tenant_id = p_tenant and internal.finance_claim_stands(e) and date_trunc('month', e.spent_on)::date between p_from and p_to
    union all
    select 'cost', case k.n when 1 then 'Salaries' else 'Employer''s share of PF, ESI and LWF' end, 'salary', p.level, 'payslip', p.id, p.month, p.business, p.entity_id, case k.n when 1 then p.pay else p.employer end
    from pii.payslip p cross join (values (1), (2)) k(n)
    where p.tenant_id = p_tenant and p.closed_at is not null and p.month between p_from and p_to
    union all
    -- the tax inside an invoiced fee was never the school's
    select 'income', 'GST in these fees, owed to the government', null, null, 'invoice', i.id, i.for_month, i.business, i.entity_id, (i.cgst + i.sgst) * case i.kind when 'invoice' then -1 else 1 end
    from pii.finance_invoice i where i.tenant_id = p_tenant and i.for_month between p_from and p_to
  ), named as (
    -- each cost under its head; a name under no head is said to be so, never left out
    select l.*, case when l.side = 'cost' then coalesce(h.head, 'Not sorted yet') else l.what end as head,
           case when l.side = 'cost' then coalesce(h.level, 'central') else 'income' end as level, case when l.side = 'cost' then coalesce(h.ord, 1000) else 0 end as ord
    from line l left join internal.finance_heads(p_tenant) h on h.list = l.list and h.name = l.name
  )
  select n.side, n.what, n.head, n.level, n.ord, k.business, n.entity_id, k.amount, k.shared, n.source, n.source_id
  from named n
  -- the founders' split in force that month: people by their hours, the campuses by their space; the office's costs are never split
  left join lateral (
    select e.v from config c cross join lateral jsonb_array_elements(c.value) e(v)
    where n.side = 'cost' and n.business = 'shared' and c.tenant_id = p_tenant and c.key = 'finance.split'
      and e.v ->> 'basis' = case when n.list = 'salary' then 'hours' when n.level = 'campus' then 'space' end and e.v ->> 'from' <= to_char(n.month, 'YYYY-MM')
    order by e.v ->> 'from' desc limit 1) s on true
  cross join lateral (
    select n.business, n.amount, false as shared where s.v is null
    union all
    -- cut at running totals, so the parts add up to the cost to the paisa
    select b.code, round(n.amount * b.upto / 100, 2) - round(n.amount * (b.upto - b.pct) / 100, 2), true
    from (select x.code, x.pct, sum(x.pct) over (order by x.ord) as upto
          from (select u.code, u.ord, coalesce((s.v ->> u.code)::numeric, 0) as pct from unnest(array['school', 'daycare', 'clubs', 'transport']) with ordinality u(code, ord)) x) b
    where s.v is not null and b.pct > 0) k
$$;

create or replace function public.finance_pnl_get(p_from date, p_to date, p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant();
begin
  perform internal.finance_founder();
  if p_from is null or p_to is null or p_to < p_from or p_to >= p_from + interval '3 years' then raise exception 'choose the months'; end if;
  return coalesce((
    with total as (
      select side, head, level, ord, what, business, sum(amount) as amount, coalesce(sum(amount) filter (where entity_id is null), 0) as unsaid
      from internal.finance_lines(v_tenant, date_trunc('month', p_from)::date, date_trunc('month', p_to)::date)
      where p_entity is null or entity_id = p_entity group by side, head, level, ord, what, business having sum(amount) <> 0
    )
    select jsonb_agg(to_jsonb(x) order by x.side desc, x.ord, x.what, x.business) from total x), '[]');
end $$;

create or replace function public.finance_entries_get(p_from date, p_to date, p_entity uuid, p_head text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant();
begin
  perform internal.finance_founder();
  if p_from is null or p_to is null or p_to < p_from or p_to >= p_from + interval '3 years' then raise exception 'choose the months'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.source_id || ':' || l.what || ':' || l.business, 'source', l.source, 'what', l.what, 'business', l.business, 'shared', l.shared, 'amount', l.amount,
             'entity', n.name, 'who', d.who, 'family_id', d.family_id, 'no', d.no, 'detail', d.detail, 'ref', d.ref, 'day', d.day, 'whole', d.whole, 'received', d.received, 'paid_on', d.paid_on, 'paid_ref', d.paid_ref)
           order by d.day, d.who, l.source_id, l.what, l.business)
    from internal.finance_lines(v_tenant, date_trunc('month', p_from)::date, date_trunc('month', p_to)::date) l
    left join pii.legal_entity n on n.id = l.entity_id
    left join lateral (
      select concat_ws(' ', h.first_name, pii.family_name(c.family_id)) as who, k.no, c.label as detail, null::text as ref, c.due_on as day, c.amount as whole,
             (select coalesce(sum(s.amount), 0) from pii.finance_split s where s.charge_id = c.id) as received, null::date as paid_on, null::text as paid_ref, c.family_id
      from fee_charge c left join child k on k.id = c.child_id left join pii.child h on h.child_id = c.child_id where l.source = 'charge' and c.id = l.source_id
      union all
      select b.vendor, null, b.note, b.bill_no, b.billed_on, b.amount, null, b.paid_on, b.paid_ref, null from pii.finance_bill b where l.source = 'bill' and b.id = l.source_id
      union all
      select e.vendor, null, concat_ws(', ', e.subcategory, e.note), 'Claim by ' || coalesce(p.name, 'staff'), e.spent_on, e.amount, null, e.paid_on, e.payment_ref, null
      from expense e left join pii.staff p on p.staff_id = e.claimant_id where l.source = 'claim' and e.id = l.source_id
      union all
      select p.name, null, 'Pay of ' || to_char(q.month, 'FMMonth YYYY'), null, (q.month + interval '1 month' - interval '1 day')::date, q.pay + q.employer, null, q.paid_on, q.paid_ref, null
      from pii.payslip q join pii.staff p on p.staff_id = q.staff_id where l.source = 'payslip' and q.id = l.source_id
      union all
      select i.bill_to, null, 'GST inside the fee', i.number, i.issued_on, i.cgst + i.sgst, null, null, null, i.family_id
      from pii.finance_invoice i where l.source = 'invoice' and i.id = l.source_id) d on true
    where l.head = p_head and l.amount <> 0 and (p_entity is null or l.entity_id = p_entity)), '[]');
end $$;

create or replace function public.finance_split_set(p_basis text, p_from date, p_percent jsonb, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_from text := to_char(p_from, 'YYYY-MM'); v_year date; v_new jsonb; v_was jsonb; v_all jsonb;
  c_codes constant text[] := array['school', 'daycare', 'clubs', 'transport'];
begin
  if coalesce(p_basis, '') not in ('space', 'hours') then raise exception 'choose what is being split'; end if;
  v_year := (date_trunc('year', internal.school_day(v_tenant, now()) - interval '3 months') + interval '3 months')::date;
  if p_from is null or p_from < v_year or p_from >= v_year + interval '2 years' then raise exception 'choose a month of this accounting year or the next'; end if;
  if jsonb_typeof(p_percent) is distinct from 'object' or exists (select from jsonb_each(p_percent) e where e.key <> all (c_codes) or jsonb_typeof(e.value) <> 'number') then
    raise exception 'say each business''s share as a number';
  end if;
  if exists (select from jsonb_each_text(p_percent) e where e.value::numeric < 0) or coalesce((select sum(e.value::numeric) from jsonb_each_text(p_percent) e), 0) <> 100 then
    raise exception 'the shares must add up to 100';
  end if;
  v_new := p_percent || jsonb_build_object('basis', p_basis, 'from', v_from);
  insert into config (tenant_id, key, value, description) values (v_tenant, 'finance.split', '[]', 'How shared costs are split between the businesses (ADR 0307).') on conflict (tenant_id, key) do nothing;
  select value into v_all from config where tenant_id = v_tenant and key = 'finance.split' for update;
  select e.v into v_was from jsonb_array_elements(v_all) e(v) where e.v ->> 'basis' = p_basis and e.v ->> 'from' <= v_from order by e.v ->> 'from' desc limit 1;
  update config set updated_at = now(), value = coalesce((select jsonb_agg(e.v) from jsonb_array_elements(v_all) e(v) where not (e.v ->> 'basis' = p_basis and e.v ->> 'from' = v_from)), '[]') || jsonb_build_array(v_new)
  where tenant_id = v_tenant and key = 'finance.split';
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (v_tenant, 'finance_shared', p_basis, 'update', v_was, v_new, v_me, 'staff:' || v_me, nullif(btrim(coalesce(p_why, '')), ''));
end $$;

create or replace function public.finance_setup_get()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_tenant uuid := public.my_tenant(); v_month date;
begin
  perform internal.finance_founder();
  v_month := date_trunc('month', internal.school_day(v_tenant, now()))::date;
  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'entities', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name) order by e.created_at, e.name)
                          from pii.legal_entity e where e.tenant_id = v_tenant), '[]'),
    'businesses', (select jsonb_agg(jsonb_build_object('code', b.code, 'entity_id', f.entity_id, 'gst_taxable', coalesce(f.gst_taxable, false)) order by b.ord)
                   from unnest(array['school', 'daycare', 'clubs', 'transport', 'shared']) with ordinality b(code, ord)
                   left join pii.finance_business f on f.tenant_id = v_tenant and f.code = b.code),
    'split', coalesce((select value from config where tenant_id = v_tenant and key = 'finance.split'), '[]'),
    'switches', coalesce((select jsonb_agg(jsonb_build_object('entity_id', e.id, 'item', i.item, 'on', coalesce(s.is_on, false),
                                   'since', to_char(r.from_month, 'YYYY-MM'),
                                   'registration_no', case when s.is_on then s.registration_no else coalesce(n.registration_no, s.registration_no) end,
                                   'next_on', n.is_on, 'next_from', to_char(n.from_month, 'YYYY-MM')) order by e.created_at, e.name, i.ord)
                 from pii.legal_entity e
                 cross join unnest(array['pf', 'esi', 'pt', 'lwf', 'tds', 'gst']) with ordinality i(item, ord)
                 left join lateral (select x.is_on, x.from_month, x.registration_no from pii.finance_switch x
                                    where x.entity_id = e.id and x.item = i.item and x.from_month <= v_month
                                    order by x.from_month desc, x.created_at desc limit 1) s on true
                 -- the first month of today's unbroken run: the earliest answered month after the last one that said otherwise
                 left join lateral (select min(m.from_month) as from_month
                                    from (select distinct on (x.from_month) x.is_on, x.from_month from pii.finance_switch x
                                          where x.entity_id = e.id and x.item = i.item and x.from_month <= v_month
                                          order by x.from_month, x.created_at desc) m
                                    where m.from_month > coalesce((select max(o.from_month)
                                      from (select distinct on (x.from_month) x.is_on, x.from_month from pii.finance_switch x
                                            where x.entity_id = e.id and x.item = i.item and x.from_month <= v_month
                                            order by x.from_month, x.created_at desc) o where o.is_on is distinct from s.is_on), '-infinity')) r on true
                 -- the next month whose newest word differs from today's (a later month is answered by its own newest row)
                 left join lateral (select m.is_on, m.from_month, m.registration_no
                                    from (select distinct on (x.from_month) x.is_on, x.from_month, x.registration_no from pii.finance_switch x
                                          where x.entity_id = e.id and x.item = i.item and x.from_month > v_month
                                          order by x.from_month, x.created_at desc) m
                                    where m.is_on is distinct from coalesce(s.is_on, false) order by m.from_month limit 1) n on true
                 where e.tenant_id = v_tenant), '[]'),
    'changes', coalesce((select jsonb_agg(to_jsonb(t) - 'stamped' order by t.stamped desc) from (
                 select l.id, l.table_name as what, l.row_id, l.before, l.after, l.reason, p.name as who, l.at as stamped,
                        to_char(l.at at time zone (select value #>> '{}' from config where tenant_id = v_tenant and key = 'school.time_zone'), 'DD-Mon-YYYY HH24:MI') as at
                 from change_log l left join pii.staff p on p.staff_id = l.staff_id
                 where l.tenant_id = v_tenant and l.table_name in ('legal_entity', 'finance_business', 'finance_switch', 'finance_shared')
                 order by l.at desc limit 30) t), '[]'));
end $$;

revoke all on function internal.finance_lines(uuid, date, date), public.finance_entries_get(date, date, uuid, text), public.finance_split_set(text, date, jsonb, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_entries_get(date, date, uuid, text), public.finance_split_set(text, date, jsonb, text) to app_web;
  end if;
end $$;

select internal.apply_conventions();
