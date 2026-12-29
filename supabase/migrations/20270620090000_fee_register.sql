-- The fee register (ADR 0303; Nimish, 29 Dec 2026: "Even if the fees have started to get recorded in the system, I'm not able to see any of those
-- revenue line items"): every fee charged and every payment of the months asked for, and where each family stands at their end, for the founders'
-- page and its Excel file.
--
--   * `charges`: each fee line by the day it falls due, reversed ones and their reversals too, so the list adds up to what was charged. What is
--     still to pay on it is the fees page's own figure (`fee_lines_left`). Only when `p_fees`: a second's work, for the file and not the page.
--   * `payments`: each payment by its day with its receipt, route and reference, and what it paid for; a reversal is its own line. The reversal of a
--     correction (`Corrected: `) stands on the day of the payment it corrects, as in the money by business, so no month counts the money twice.
--   * `families`: at the last day asked for (today, in a month still running), what fell due after discounts, what came in, what is due and unpaid,
--     and what is paid in advance, from the fees page's own steps (`fee_due_steps`). The two are never set off against each other: one fee can be
--     late while the next is paid. For every family: due - received = unpaid - ahead. Of the money received, `next_year` is for fees of a school
--     year not yet begun and `spare` is for no fee at all yet. A payment reversed since is not counted at an earlier day either.
--
-- Reads only; owners only. ADDITIVE ONLY. Written to run twice.

create or replace function public.finance_register_get(p_from date, p_to date, p_fees boolean) returns jsonb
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
               'amount', c.amount, 'left', coalesce(l.left_to_pay, 0),
               'state', case when c.reverses is not null then 'reversal' when exists (select from fee_charge r where r.reverses = c.id) then 'reversed' else 'stands' end)
             order by c.due_on, c.created_at, c.id)
      from fee_charge c join fee_plan p on p.id = c.plan_id
      left join pii.child ch on ch.child_id = c.child_id
      left join lateral (select x.business, x.entity_id from pii.finance_tag x where x.charge_id = c.id order by x.seq desc limit 1) t on true
      left join pii.legal_entity n on n.id = t.entity_id
      left join (select l.charge_id, l.left_to_pay from (select distinct family_id from fee_charge where tenant_id = v_tenant and due_on between v_from and v_end and p_fees) f
                 cross join lateral fee_lines_left(v_at, f.family_id) l) l on l.charge_id = c.id
      where p_fees and c.tenant_id = v_tenant and c.due_on between v_from and v_end), '[]'),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'day', d.day, 'family_id', y.family_id, 'family', pii.family_name(y.family_id),
               'receipt', coalesce(y.receipt_no, e.receipt_no), 'route', y.route, 'reference', y.reference, 'amount', y.amount,
               'for', (select string_agg(q.label, ', ' order by q.due_on, q.label) from (
                         select c.label, min(c.due_on) as due_on from pii.finance_split x join fee_charge c on c.id = x.charge_id
                         where x.payment_id = y.id group by c.label having sum(x.amount) <> 0) q),
               'state', case when y.reverses is not null then 'reversal' when exists (select from fee_payment r where r.reverses = y.id) then 'reversed' else 'stands' end)
             order by d.day, y.created_at, y.id)
      from fee_payment y left join fee_payment o on o.id = y.reverses left join fee_receipt_earlier e on e.payment_id = y.id
      cross join lateral (select case when y.note like 'Corrected: %' then coalesce(o.paid_on, y.paid_on) else y.paid_on end as day) d
      where y.tenant_id = v_tenant and d.day between v_from and v_end), '[]'),
    'families', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'family', pii.family_name(q.id), 'due', q.due, 'received', q.received,
               'unpaid', q.due - q.on_due, 'ahead', q.received - q.on_due, 'next_year', q.next_year, 'spare', q.received - q.placed)
             order by lower(pii.family_name(q.id)) nulls last, q.id)
      from (
        select f.id, coalesce(s.due, 0) as due, coalesce(y.received, 0) as received, coalesce(s.on_due, 0) as on_due, coalesce(s.next_year, 0) as next_year,
               coalesce(s.placed, 0) as placed
        from family f
        left join (select z.family_id, sum(z.amount) filter (where z.due_on <= v_at) as due, sum(least(z.amount, z.paid)) filter (where z.due_on <= v_at) as on_due,
                          sum(least(z.amount, z.paid)) filter (where p.starts_on > v_at) as next_year, sum(least(z.amount, z.paid)) as placed
                   from fee_due_steps(v_at) z join fee_plan p on p.id = z.plan_id where z.tenant_id = v_tenant group by 1) s on s.family_id = f.id
        left join (select p.family_id, sum(p.amount) as received from fee_payment p
                   where p.tenant_id = v_tenant and p.paid_on <= v_at and p.reverses is null and not exists (select from fee_payment r where r.reverses = p.id)
                   group by 1) y on y.family_id = f.id
        where f.tenant_id = v_tenant and (s.family_id is not null or y.family_id is not null)) q), '[]'));
end $$;

revoke all on function public.finance_register_get(date, date, boolean) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_register_get(date, date, boolean) to app_web;
  end if;
end $$;
