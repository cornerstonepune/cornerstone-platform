-- ADR 0248 item 8: "Next payment" on the parent's year card names the first future date whose lines add up to more
-- than nothing. A due date that was moved (a reversal and its original, both on the old date) summed to ₹0, so twelve
-- families read "Next payment ₹0 on 25 December" after migration 20270501100000. Same columns, same door.
create or replace function pii.parent_account(p_parent uuid)
returns table (owed numeric, paid numeric, balance numeric, due_now numeric, next_due date, next_amount numeric)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p where p.id = p_parent
  )
  select a.owed, a.paid, a.balance,
         greatest(coalesce((select sum(c.amount) from public.fee_charge c
                            where c.family_id = me.family_id and c.due_on <= me.today), 0) - a.paid, 0)::numeric(12, 2),
         n.due_on, n.amount
  from me
  join public.fee_account a on a.family_id = me.family_id
  left join lateral (
    select c.due_on, sum(c.amount)::numeric(12, 2) as amount from public.fee_charge c
    where c.family_id = me.family_id and c.due_on > me.today
    group by c.due_on having sum(c.amount) > 0 order by c.due_on limit 1
  ) n on true
$$;
