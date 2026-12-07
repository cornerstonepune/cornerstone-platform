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
--   3. The family's payments (`fee_payment`, reversals included) fill the steps in order of due date, then the
--      year's start, then plan id: the oldest charge first, whatever year it is in.
--   4. What is paid beyond every step sits on the family's last step (latest due date) as credit (`paid > amount`).
--   5. A step of 0 (a reversed line, a credit date) is not listed, unless it is the family's last.
-- * `fee_year_account`: per family and year: owed = the year's net charges, paid = its steps' paid, balance = owed -
--   paid. Over a family's years the balances add up to `fee_account.balance` (engine fees check year-balance).
--
-- Views only, security invoker (the caller's rules apply); no table or row changes.

create or replace view fee_due_step with (security_invoker = true) as
with b as (
  select c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on, sum(c.amount) as net
  from fee_charge c join fee_plan p on p.id = c.plan_id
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
), g as (
  select s.*,
         coalesce(sum(s.amount) over (partition by s.family_id order by s.due_on, s.starts_on, s.plan_id
                                      rows between unbounded preceding and 1 preceding), 0) as before,
         row_number() over (partition by s.family_id order by s.due_on desc, s.starts_on desc, s.plan_id desc) = 1 as last
  from s
), pay as (
  select family_id, sum(amount) as paid from fee_payment group by family_id
)
select g.tenant_id, g.family_id, g.plan_id, g.due_on,
       g.amount::numeric(12, 2) as amount,
       (case when g.last then greatest(0, coalesce(pay.paid, 0) - g.before)
             else greatest(0, least(g.amount, coalesce(pay.paid, 0) - g.before)) end)::numeric(12, 2) as paid
from g left join pay on pay.family_id = g.family_id
where g.amount > 0 or g.last;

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
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on fee_due_step, fee_year_account to app_web;
  end if;
end $$;
