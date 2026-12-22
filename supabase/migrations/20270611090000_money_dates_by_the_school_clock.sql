-- One clock (CP-24, tests/test_one_clock.py): three money functions fell back to the server's `current_date` when the school's day could not
-- be read: internal.finance_settle (ADR 0282, 20270603/20270605), public.finance_bills_get and public.finance_bill_pay (20270607). The server's
-- date is a day behind Pune's between midnight and 05:30 IST, the bug the audit removed everywhere else. Each now uses the school's day only, as
-- every other function since the audit does. Nothing else changes; `create or replace` keeps their grants. Written to run twice.

-- The founders' split of a payment (ADR 0282) follows the same rule: money for daycare and clubs goes to those charges first. Only that order is new.
create or replace function internal.finance_settle(p_family uuid, p_opening boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; c record; v_left numeric; v_take numeric; v_day date; v_today date; v_fresh uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('finance_settle:' || p_family, 0));
  select internal.school_day(f.tenant_id, now()) into v_today from family f where f.id = p_family;
  -- every payment starts with its whole amount on no charge
  with made as (
    insert into pii.finance_split (tenant_id, payment_id, amount, on_date)
    select x.tenant_id, x.id, x.amount, x.paid_on from fee_payment x
    where x.family_id = p_family and x.reverses is null and not exists (select from pii.finance_split s where s.payment_id = x.id)
    returning payment_id
  ) select coalesce(array_agg(payment_id), '{}') into v_fresh from made;
  -- a reversal is the exact opposite of what its payment had paid for: on its own day (the money went back), but for a correction of the entry
  -- (`Corrected: `, fees/[family]/actions.ts) on the days of the rows it undoes, since the fixed payment keeps the old one's day
  insert into pii.finance_split (tenant_id, payment_id, charge_id, amount, on_date)
  select r.tenant_id, r.id, s.charge_id, -sum(s.amount), d.day
  from fee_payment r join pii.finance_split s on s.payment_id = r.reverses
  cross join lateral (select case when r.note like 'Corrected: %' then s.on_date else r.paid_on end as day) d
  where r.family_id = p_family and r.reverses is not null and not exists (select from pii.finance_split x where x.payment_id = r.id)
  group by r.tenant_id, r.id, s.charge_id, d.day having sum(s.amount) <> 0;
  -- a charge owing less than was put on it gives the rest back
  for c in select o.charge_id, sum(s.amount) - o.owed as over from internal.finance_owed(p_family) o join pii.finance_split s on s.charge_id = o.charge_id
           group by o.charge_id, o.owed having sum(s.amount) > o.owed loop
    v_left := c.over;
    for p in select y.id, y.tenant_id, sum(s.amount) as on_it from pii.finance_split s join fee_payment y on y.id = s.payment_id
             where s.charge_id = c.charge_id and y.reverses is null and not exists (select from fee_payment r where r.reverses = y.id)
             group by y.id, y.tenant_id, y.paid_on, y.created_at having sum(s.amount) > 0 order by y.paid_on desc, y.created_at desc, y.id desc loop
      exit when v_left <= 0;
      v_take := least(v_left, p.on_it);
      insert into pii.finance_split (tenant_id, payment_id, charge_id, amount, on_date)
      values (p.tenant_id, p.id, c.charge_id, -v_take, v_today), (p.tenant_id, p.id, null, v_take, v_today);
      v_left := v_left - v_take;
    end loop;
  end loop;
  -- money on no charge goes to what is owed
  for p in select y.id, y.tenant_id, y.plan_id, y.covers, y.paid_on, sum(s.amount) as free from fee_payment y join pii.finance_split s on s.payment_id = y.id and s.charge_id is null
           where y.family_id = p_family and y.reverses is null and not exists (select from fee_payment r where r.reverses = y.id)
           group by y.id, y.tenant_id, y.plan_id, y.covers, y.paid_on, y.created_at having sum(s.amount) > 0 order by y.paid_on, y.created_at, y.id loop
    v_left := p.free;
    v_day := case when p_opening or p.id = any (v_fresh) then p.paid_on else v_today end;
    for c in select o.charge_id, o.owed - coalesce((select sum(s.amount) from pii.finance_split s where s.charge_id = o.charge_id), 0) as due
             from internal.finance_owed(p_family) o join fee_charge w on w.id = o.charge_id
             order by (p.covers = 'care' and num_nonnulls(w.care_booking_id, w.club_place_id) > 0) desc nulls last,
                      (o.plan_id is not distinct from p.plan_id) desc, o.due_on, o.made, o.charge_id loop
      exit when v_left <= 0;
      continue when c.due <= 0;
      v_take := least(v_left, c.due);
      insert into pii.finance_split (tenant_id, payment_id, charge_id, amount, on_date)
      values (p.tenant_id, p.id, null, -v_take, v_day), (p.tenant_id, p.id, c.charge_id, v_take, v_day);
      v_left := v_left - v_take;
    end loop;
  end loop;
end $$;

-- The bills of a month (what they are a cost of) and every unpaid one, whatever its month; the kinds; which entities keep tax (TDS) this month.
create or replace function public.finance_bills_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_from date;
begin
  perform internal.finance_founder();
  v_today := internal.school_day(v_tenant, now());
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

-- A bill paid, whole, on one day. Tax kept back (TDS) only while the entity's TDS switch is on for that month.
create or replace function public.finance_bill_pay(p_id uuid, p_on date, p_ref text, p_tds numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); b pii.finance_bill;
begin
  select * into b from pii.finance_bill where id = p_id and tenant_id = v_tenant for update;
  if not found then raise exception 'that bill was not found'; end if;
  if p_on is null or p_on > internal.school_day(v_tenant, now()) then raise exception 'say the day it was paid: today or before'; end if;
  if btrim(coalesce(p_ref, '')) = '' then raise exception 'say the bank reference, or cash'; end if;
  if coalesce(p_tds, 0) < 0 or p_tds = 'NaN' or coalesce(p_tds, 0) >= b.amount then raise exception 'the tax kept back is less than the bill'; end if;
  if coalesce(p_tds, 0) > 0 and not internal.finance_on(b.entity_id, 'tds', date_trunc('month', p_on)::date) then
    raise exception 'TDS is off for that entity: turn it on in Finance setup first';
  end if;
  update pii.finance_bill set paid_on = p_on, paid_ref = btrim(p_ref), tds_amount = coalesce(p_tds, 0), paid_by = v_me where id = p_id;
end $$;
