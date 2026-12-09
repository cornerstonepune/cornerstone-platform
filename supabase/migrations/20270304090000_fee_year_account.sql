-- A payment clears the oldest charge first, across fee years (ADR 0161).
--
-- `fee_payment` names a family, never a year: since 7 Dec 2026 a family can owe on 2026-27 (copied, ADR 0158) and
-- 2027-28 (computed, ADR 0144) at once, and every reader that took "paid" from `fee_account` counted all of a
-- family's payments against one year. Two views give each year its share, read, never stored:
--
-- * `fee_due_step`: per family, year (plan) and due date, what falls due then and how much of it is paid.
--   1. A step's net amount = the sum of the family's `fee_charge` rows in that plan with that due date (reversals and
--      benefits included, so a reversed line nets to 0 on its own date).
--   2. A date whose net is below 0 is credit for its year, taken off that year's earliest positive steps, so every step is
--      >= 0 and a year's steps add up to greatest(0, the year's net).
--   3. A payment the office marked for a year (`fee_payment.plan_id`, new, nullable; a reversed payment counts for none)
--      fills that year's steps first, oldest first. Every other payment, and what a marked one left over, fills the
--      steps in order of due date, then the year's start, then plan id: the oldest charge first, whatever year.
--   4. What is paid beyond every step sits on the family's last step (latest due date) as credit (`paid > amount`).
--   5. A step of 0 (a reversed line, a credit date) is not listed, unless it is the family's last.
-- * `fee_year_account`: per family and year: owed = the year's net charges, paid = its steps' paid, balance = owed -
--   paid. Over a family's years the balances add up to `fee_account.balance` (engine fees check year-balance).
--
-- One nullable column on fee_payment (no row changed); a function `fee_due_steps(upto, family)` (the split as of a
-- day, for pay-in-full) and two views on it, security invoker (the caller's rules apply).

alter table fee_payment add column if not exists plan_id uuid references fee_plan(id);
comment on column fee_payment.plan_id is
  'the year the office says the payment is for (ADR 0161 item 5); null = the oldest charge first.';

-- The split as of a day: standing payments (not a reversal, never reversed) dated on or before `p_upto` (infinity =
-- all; with every payment the reversals cancel out the same), for one family or (null) every family. `p_plan`, for
-- pay-in-full: another year's steps due after `p_upto` wait behind that year's, as they were not owed by the day.
create or replace function fee_due_steps(p_upto date, p_family uuid default null, p_plan uuid default null)
returns table (tenant_id uuid, family_id uuid, plan_id uuid, due_on date, amount numeric, paid numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
with b as (
  select c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on, sum(c.amount) as net
  from fee_charge c join fee_plan p on p.id = c.plan_id
  where p_family is null or c.family_id = p_family
  group by c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on
), y as (
  select b.*,
         sum(greatest(b.net, 0)) over (partition by b.family_id, b.plan_id order by b.due_on) as pos_cum,
         -sum(least(b.net, 0)) over (partition by b.family_id, b.plan_id) as credit
  from b
), s as (
  select y.tenant_id, y.family_id, y.plan_id, y.starts_on, y.due_on,
         greatest(0, y.pos_cum - y.credit) - greatest(0, y.pos_cum - greatest(y.net, 0) - y.credit) as amount
  from y
), pays as (
  select p.family_id, p.plan_id, p.amount
  from fee_payment p
  where p.reverses is null and not exists (select 1 from fee_payment r where r.reverses = p.id)
    and p.paid_on <= p_upto and (p_family is null or p.family_id = p_family)
), directed as (
  select family_id, plan_id, sum(amount) as d from pays where plan_id is not null group by family_id, plan_id
), d as (
  -- 1. a payment for a year fills that year's steps, oldest first
  select s.*,
         greatest(0, least(s.amount, coalesce(x.d, 0) - coalesce(sum(s.amount) over (partition by s.family_id, s.plan_id
           order by s.due_on rows between unbounded preceding and 1 preceding), 0))) as dpaid
  from s left join directed x on x.family_id = s.family_id and x.plan_id = s.plan_id
), pool as (
  -- 2. the rest: undirected payments, and what a year's payments left over (or a year with no step)
  select f.family_id, coalesce(sum(f.amt), 0) as rest from (
    select family_id, amount as amt from pays where plan_id is null
    union all
    select x.family_id, x.d - coalesce((select sum(d.dpaid) from d where d.family_id = x.family_id and d.plan_id = x.plan_id), 0)
    from directed x
  ) f group by f.family_id
), k as (
  select d.*, (p_plan is not null and d.plan_id <> p_plan and d.due_on > p_upto) as later from d
), g as (
  select k.*,
         coalesce(sum(k.amount - k.dpaid) over (partition by k.family_id order by k.later, k.due_on, k.starts_on, k.plan_id
                  rows between unbounded preceding and 1 preceding), 0) as before,
         row_number() over (partition by k.family_id
                            order by k.later desc, k.due_on desc, k.starts_on desc, k.plan_id desc) = 1 as last
  from k
)
-- 3. the rest fills every year's steps by due date, then the year's start; what is left is credit on the last step
select g.tenant_id, g.family_id, g.plan_id, g.due_on,
       g.amount::numeric(12, 2),
       (g.dpaid + case when g.last then greatest(0, coalesce(pool.rest, 0) - g.before)
                      else greatest(0, least(g.amount - g.dpaid, coalesce(pool.rest, 0) - g.before)) end)::numeric(12, 2)
from g left join pool on pool.family_id = g.family_id
where g.amount > 0 or g.last
$$;

revoke execute on function fee_due_steps(date, uuid, uuid) from public;

create or replace view fee_due_step with (security_invoker = true) as
select * from fee_due_steps('infinity');

create or replace view fee_year_account with (security_invoker = true) as
select o.tenant_id, o.family_id, o.plan_id,
       o.owed::numeric(12, 2) as owed,
       coalesce(d.paid, 0)::numeric(12, 2) as paid,
       (o.owed - coalesce(d.paid, 0))::numeric(12, 2) as balance
from (select tenant_id, family_id, plan_id, sum(amount) as owed from fee_charge group by tenant_id, family_id, plan_id) o
left join (select family_id, plan_id, sum(paid) as paid from fee_due_step group by family_id, plan_id) d
  on d.family_id = o.family_id and d.plan_id = o.plan_id;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on fee_due_step, fee_year_account to app_engine;
    grant execute on function fee_due_steps(date, uuid, uuid) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on fee_due_step, fee_year_account to app_web;
    grant execute on function fee_due_steps(date, uuid, uuid) to app_web;
  end if;
end $$;
