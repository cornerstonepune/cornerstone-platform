-- The parent's fees, one fee year at a time (live review of 17-18 Dec 2026). The parent's Fees page and Home read
-- `pii.parent_account`, which is the family's whole account: every year's charges at once. Their box was titled "This
-- school year" and read "Fees for the year ₹2,28,000" for a family owing 2026-27 (₹1,07,000), a January daycare month
-- (₹11,000, in the 2026-27 plan) and all of 2027-28 (₹1,10,000).
--
-- One read-only door, the same shape as pii.parent_account: `pii.parent_fee_years(parent)` → one row per fee year the
-- family has a charge or a payment in, oldest first: what the year charges (its net `fee_charge`), its share of the
-- family's payments as `fee_year_account` splits them (`fee_due_steps`, ADR 0161: the oldest charge first, across
-- years), and what of it is due by the school's today and unpaid. Over a family's years, owed and paid add up to
-- pii.parent_account's. Nothing is written; no table changes.
create or replace function pii.parent_fee_years(p_parent uuid)
returns table (year_label text, owed numeric, paid numeric, due_now numeric)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p where p.id = p_parent
  ), owed as (
    select c.plan_id, sum(c.amount) as owed from public.fee_charge c join me on me.family_id = c.family_id
    group by c.plan_id
  ), steps as (
    select s.plan_id, sum(s.paid) as paid,
           sum(greatest(s.amount - s.paid, 0)) filter (where s.due_on <= me.today) as due_now
    from me cross join lateral public.fee_due_steps('infinity', me.family_id) s
    group by s.plan_id
  )
  select fp.year_label, o.owed::numeric(12, 2), coalesce(st.paid, 0)::numeric(12, 2),
         coalesce(st.due_now, 0)::numeric(12, 2)
  from owed o
  join public.fee_plan fp on fp.id = o.plan_id
  left join steps st on st.plan_id = o.plan_id
  where o.owed <> 0 or coalesce(st.paid, 0) <> 0
  order by fp.starts_on
$$;

revoke all on function pii.parent_fee_years(uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_fee_years(uuid) to app_web;
  end if;
end $$;
