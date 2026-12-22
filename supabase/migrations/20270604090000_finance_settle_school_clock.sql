-- One clock (CP-24, tests/test_one_clock.py): `internal.finance_settle` (ADR 0282, 20270603090000_finance_tags.sql) fell back to the server's
-- `current_date` when the school's day could not be read. A payment split on the server's date is dated a day early between midnight in Pune
-- and 05:30 IST, the bug the audit removed everywhere else. The school's day is now the only date the function uses, as every other function
-- since the audit does. The rest of the function is unchanged; `create or replace` keeps its grants. Written to run twice.

-- A payment's own first split is on its day; a later move is on the day it is made (p_opening: rows that were there before this file, on their day).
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
  for p in select y.id, y.tenant_id, y.plan_id, y.paid_on, sum(s.amount) as free from fee_payment y join pii.finance_split s on s.payment_id = y.id and s.charge_id is null
           where y.family_id = p_family and y.reverses is null and not exists (select from fee_payment r where r.reverses = y.id)
           group by y.id, y.tenant_id, y.plan_id, y.paid_on, y.created_at having sum(s.amount) > 0 order by y.paid_on, y.created_at, y.id loop
    v_left := p.free;
    v_day := case when p_opening or p.id = any (v_fresh) then p.paid_on else v_today end;
    for c in select o.charge_id, o.owed - coalesce((select sum(s.amount) from pii.finance_split s where s.charge_id = o.charge_id), 0) as due
             from internal.finance_owed(p_family) o order by (o.plan_id is not distinct from p.plan_id) desc, o.due_on, o.made, o.charge_id loop
      exit when v_left <= 0;
      continue when c.due <= 0;
      v_take := least(v_left, c.due);
      insert into pii.finance_split (tenant_id, payment_id, charge_id, amount, on_date)
      values (p.tenant_id, p.id, null, -v_take, v_day), (p.tenant_id, p.id, c.charge_id, v_take, v_day);
      v_left := v_left - v_take;
    end loop;
  end loop;
end $$;
