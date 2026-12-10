-- The parent's fee statement (ADR 0215): every charge and every payment of the signed-in parent's own family, oldest first,
-- with the running balance, so the Fees tab shows the whole year and not only the receipts that began on 9 Dec 2026.
--
-- * Read only. One door, `pii.parent_statement(parent)`, the same shape of door as pii.parent_pay and pii.parent_receipts:
--   it starts from public.parent, so a parent id only ever reaches its own family's rows; an unknown id returns no rows.
-- * A charge or payment that was reversed, and its reversal, are left out together: the pair adds to nothing and would only
--   confuse a parent. Everything else is counted exactly as fee_account counts it, so the last balance equals
--   fee_account.balance for the family (future instalments included; `due` says whether the date has come).
-- * A charge on the same day as a payment is listed first. Ties break on when the row was recorded, then its id.
-- * No staff names, notes or recorded_by leave this door: only what a parent reads on a receipt.

create or replace function pii.parent_statement(p_parent uuid)
returns table (id uuid, on_date date, entry text, label text, child_first_name text, year_label text, route text,
               receipt_no text, charged numeric, paid numeric, balance numeric, due boolean)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), lines as (
    select c.id, c.due_on as on_date, 'charge'::text as entry, c.label, pc.first_name as child_first_name,
           fp.year_label, null::text as route, null::text as receipt_no, c.amount as charged, 0::numeric as paid,
           c.created_at
    from me join public.fee_charge c on c.family_id = me.family_id
    join public.fee_plan fp on fp.id = c.plan_id
    left join pii.child pc on pc.child_id = c.child_id
    where c.reverses is null and not exists (select 1 from public.fee_charge y where y.reverses = c.id)
    union all
    select p.id, p.paid_on, 'payment', null, null, null, p.route, p.receipt_no, 0, p.amount, p.created_at
    from me join public.fee_payment p on p.family_id = me.family_id
    where p.reverses is null and not exists (select 1 from public.fee_payment y where y.reverses = p.id)
  )
  select l.id, l.on_date, l.entry, l.label, l.child_first_name, l.year_label, l.route, l.receipt_no,
         l.charged::numeric(12, 2), l.paid::numeric(12, 2),
         sum(l.charged - l.paid) over (order by l.on_date, l.entry = 'payment', l.created_at, l.id)::numeric(12, 2),
         l.on_date <= (select today from me)
  from lines l
  order by l.on_date, l.entry = 'payment', l.created_at, l.id
$$;

revoke all on function pii.parent_statement(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_statement(uuid) to app_web;
  end if;
end $$;
