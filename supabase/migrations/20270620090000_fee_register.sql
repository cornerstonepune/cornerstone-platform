-- The fee register (ADR 0303; Nimish, 29 Dec 2026: "Even if the fees have started to get recorded in the system, I'm not able to see any of those
-- revenue line items"): every fee charged and every payment of the months asked for, and where each family stands at their end, for the founders'
-- page and its Excel file.
--
--   * `charges`: each fee line by the day it falls due, reversed ones and their reversals too, so the list adds up to what was charged.
--   * `payments`: each payment by its day with its receipt, route and reference, and what it paid for; a reversal is its own line.
--   * `families`: at the last day asked for (today, in a month still running), what fell due (a discount
--     comes off as the fees page takes it), what came in, what is due and unpaid, and what is
--     paid in advance. The two are never set off against each other across a family's lines: one fee can be late while the next is paid.
--     For every family: due - received = unpaid - ahead. `next_year` is the part of the money that is for a school year not yet begun.
--
-- Reads only; owners only. ADDITIVE ONLY. Written to run twice.

create or replace function public.finance_register_get(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_from date; v_end date; v_at date;
begin
  perform internal.finance_founder();
  v_today := internal.school_day(v_tenant, now());
  v_end := (date_trunc('month', coalesce(p_to, v_today)) + interval '1 month' - interval '1 day')::date;
  v_from := date_trunc('month', coalesce(p_from, v_end))::date;
  if v_from > v_end then raise exception 'the first month comes after the last'; end if;
  v_at := least(v_end, v_today);
  return jsonb_build_object(
    'from', to_char(v_from, 'YYYY-MM'), 'to', to_char(v_end, 'YYYY-MM'), 'at', v_at,
    'charges', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'day', c.due_on, 'family_id', c.family_id, 'family', pii.family_name(c.family_id), 'child', ch.first_name,
               'words', c.label, 'year', to_char(p.starts_on, 'YYYY') || '-' || to_char(p.starts_on + interval '1 year', 'YY'), 'business', t.business, 'entity', n.name,
               'amount', c.amount, 'paid', coalesce(s.paid, 0),
               'state', case when c.reverses is not null then 'reversal' when exists (select from fee_charge r where r.reverses = c.id) then 'reversed' else 'stands' end)
             order by c.due_on, c.created_at, c.id)
      from fee_charge c join fee_plan p on p.id = c.plan_id
      left join pii.child ch on ch.child_id = c.child_id
      left join lateral (select x.business, x.entity_id from pii.finance_tag x where x.charge_id = c.id order by x.seq desc limit 1) t on true
      left join pii.legal_entity n on n.id = t.entity_id
      left join lateral (select sum(x.amount) as paid from pii.finance_split x where x.charge_id = c.id and x.on_date <= v_at) s on true
      where c.tenant_id = v_tenant and c.due_on between v_from and v_end), '[]'),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'day', y.paid_on, 'family_id', y.family_id, 'family', pii.family_name(y.family_id),
               'receipt', coalesce(y.receipt_no, e.receipt_no), 'route', y.route, 'reference', y.reference, 'amount', y.amount,
               'for', (select string_agg(q.label, ', ' order by q.due_on, q.label) from (
                         select c.label, min(c.due_on) as due_on from pii.finance_split x join fee_charge c on c.id = x.charge_id
                         where x.payment_id = y.id group by c.label having sum(x.amount) <> 0) q),
               'state', case when y.reverses is not null then 'reversal' when exists (select from fee_payment r where r.reverses = y.id) then 'reversed' else 'stands' end)
             order by y.paid_on, y.created_at, y.id)
      from fee_payment y left join fee_receipt_earlier e on e.payment_id = y.id
      where y.tenant_id = v_tenant and y.paid_on between v_from and v_end), '[]'),
    'families', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'family', pii.family_name(q.id), 'due', q.due, 'received', q.received,
               'unpaid', greatest(q.due - q.on_due, 0), 'ahead', q.received - q.on_due + greatest(q.on_due - q.due, 0), 'next_year', q.next_year)
             order by lower(pii.family_name(q.id)) nulls last, q.id)
      from (
        select f.id, coalesce(c.due, 0) as due, coalesce(y.received, 0) as received, coalesce(s.on_due, 0) as on_due, coalesce(s.next_year, 0) as next_year
        from family f
        left join lateral (select f.id as family_id, sum(o.owed) as due from internal.finance_owed(f.id) o where o.due_on <= v_at having count(*) > 0) c on true
        left join (select family_id, sum(amount) as received from fee_payment where tenant_id = v_tenant and paid_on <= v_at group by 1) y on y.family_id = f.id
        left join (select z.family_id, sum(x.amount) filter (where g.due_on <= v_at) as on_due, sum(x.amount) filter (where p.starts_on > v_at) as next_year
                   from pii.finance_split x join fee_payment z on z.id = x.payment_id join fee_charge g on g.id = x.charge_id join fee_plan p on p.id = g.plan_id
                   where x.tenant_id = v_tenant and x.on_date <= v_at group by 1) s on s.family_id = f.id
        where f.tenant_id = v_tenant and (c.family_id is not null or y.family_id is not null)) q), '[]'));
end $$;

revoke all on function public.finance_register_get(date, date) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_register_get(date, date) to app_web;
  end if;
end $$;
