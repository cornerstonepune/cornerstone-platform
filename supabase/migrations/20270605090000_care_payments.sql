-- ADR 0283 (Nimish, 22 Dec 2026, on the card "Count a parent's daycare payment towards daycare, even with older school fees
-- unpaid?": "Yes, daycare money to daycare").
--
--   * `fee_payment.covers` and `pii.payment_claim.covers`: 'care' = the money is for daycare and clubs; null = as before (the year it names, else
--     the oldest charge first).
--   * `fee_due_parts`: the split of ADR 0161 with each due date's step in two parts, daycare and clubs beside the rest. Other money
--     is placed as before; a 'care' payment then fills what is still owed for daycare and clubs, oldest first, and leaves the rest to the oldest charge. `fee_due_steps` is its sum, so a family with no
--     'care' payment has exactly the split it had.
--   * `fee_lines_left`: what is left to pay of each charge that stands. Paid / Not paid of a daycare month, the late fee, the parent's due and
--     coming-up lines all read this one answer.
-- Written to run twice.

alter table fee_payment add column if not exists covers text;
alter table pii.payment_claim add column if not exists covers text;
do $$ begin
  if not exists (select from pg_constraint where conname = 'fee_payment_covers_check') then
    alter table fee_payment add constraint fee_payment_covers_check check (covers is null or (covers = 'care' and plan_id is null));
  end if;
  if not exists (select from pg_constraint where conname = 'payment_claim_covers_check') then
    alter table pii.payment_claim add constraint payment_claim_covers_check check (covers = 'care');
  end if;
end $$;
comment on column fee_payment.covers is 'care: the money is for daycare and clubs (ADR 0283); null: the year it names, else the oldest charge first.';
comment on column pii.payment_claim.covers is 'what the parent says the money is for: care = daycare and clubs (ADR 0283).';

create or replace function public.fee_due_parts(p_upto date, p_family uuid default null, p_plan uuid default null)
returns table (tenant_id uuid, family_id uuid, plan_id uuid, due_on date, care boolean, amount numeric, paid numeric)
language sql stable set search_path = public, pg_temp as $$
with b as (
  select c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on, sum(c.amount) as net,
         coalesce(sum(c.amount) filter (where coalesce(o.care_booking_id, o.club_place_id, c.care_booking_id, c.club_place_id) is not null), 0) as net_care
  from fee_charge c join fee_plan p on p.id = c.plan_id left join fee_charge o on o.id = c.reverses
  where p_family is null or c.family_id = p_family
  group by c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on
), y as (
  select b.*,
         sum(greatest(b.net, 0)) over (partition by b.family_id, b.plan_id order by b.due_on) as pos_cum,
         -sum(least(b.net, 0)) over (partition by b.family_id, b.plan_id) as credit
  from b
), t as (
  select y.tenant_id, y.family_id, y.plan_id, y.starts_on, y.due_on, y.net_care,
         greatest(0, y.pos_cum - y.credit) - greatest(0, y.pos_cum - greatest(y.net, 0) - y.credit) as amount
  from y
), s as (
  -- each step in two parts that add up to it: daycare and clubs, and the rest (a benefit comes off the rest first)
  select t.tenant_id, t.family_id, t.plan_id, t.starts_on, t.due_on, v.care, v.amount
  from t cross join lateral (values (true, least(greatest(t.net_care, 0), t.amount)),
                                    (false, t.amount - least(greatest(t.net_care, 0), t.amount))) v (care, amount)
  where v.amount > 0 or not v.care
), pays as (
  select p.family_id, p.plan_id, p.covers, p.amount
  from fee_payment p
  where p.reverses is null and not exists (select 1 from fee_payment r where r.reverses = p.id)
    and p.paid_on <= p_upto and (p_family is null or p.family_id = p_family)
), directed as (
  select family_id, plan_id, sum(amount) as d from pays where plan_id is not null group by family_id, plan_id
), d as (
  -- 1. a payment for a year fills that year's steps, oldest first
  select s.*,
         greatest(0, least(s.amount, coalesce(x.d, 0) - coalesce(sum(s.amount) over (partition by s.family_id, s.plan_id
           order by s.due_on, s.care desc rows between unbounded preceding and 1 preceding), 0))) as dpaid
  from s left join directed x on x.family_id = s.family_id and x.plan_id = s.plan_id
), pool as (
  -- what is not marked, and what a payment for a year left over (or for a year with no step)
  select f.family_id, coalesce(sum(f.amt), 0) as rest from (
    select family_id, amount as amt from pays where plan_id is null and covers is null
    union all
    select x.family_id, x.d - coalesce((select sum(d.dpaid) from d where d.family_id = x.family_id and d.plan_id = x.plan_id), 0)
    from directed x
  ) f group by f.family_id
), k as (
  select d.*, (p_plan is not null and d.plan_id <> p_plan and d.due_on > p_upto) as later from d
), g as (
  -- 2. it fills every year's steps by due date, then the year's start
  select k.*,
         greatest(0, least(k.amount - k.dpaid, coalesce(pool.rest, 0) - coalesce(sum(k.amount - k.dpaid) over (partition by k.family_id
           order by k.later, k.due_on, k.starts_on, k.plan_id, k.care desc rows between unbounded preceding and 1 preceding), 0))) as ppaid,
         row_number() over (partition by k.family_id
                            order by k.later desc, k.due_on desc, k.starts_on desc, k.plan_id desc, k.care) = 1 as last
  from k left join pool on pool.family_id = k.family_id
), c as (
  -- 3. a payment for daycare and clubs fills what is still owed for those, oldest first: never a month already paid
  select g.*,
         case when g.care then greatest(0, least(g.amount - g.dpaid - g.ppaid, coalesce(x.d, 0) - coalesce(sum(g.amount - g.dpaid - g.ppaid)
           over (partition by g.family_id, g.care order by g.due_on, g.starts_on, g.plan_id rows between unbounded preceding and 1 preceding), 0)))
         else 0 end as cpaid
  from g left join (select family_id, sum(amount) as d from pays where covers = 'care' group by family_id) x on x.family_id = g.family_id
), r as (
  select c.*, c.dpaid + c.ppaid + c.cpaid as so_far,
         coalesce((select sum(p.amount) from pays p where p.family_id = c.family_id), 0)
           - sum(c.dpaid + c.ppaid + c.cpaid) over (partition by c.family_id) as over
  from c
), z as (
  select r.*, coalesce(sum(r.amount - r.so_far) over (partition by r.family_id order by r.later, r.due_on, r.starts_on, r.plan_id, r.care desc
                rows between unbounded preceding and 1 preceding), 0) as before
  from r
)
-- 4. what is left over fills whatever is still owed, oldest first; beyond every step it is credit on the last
select z.tenant_id, z.family_id, z.plan_id, z.due_on, z.care,
       z.amount::numeric(12, 2),
       (z.so_far + case when z.last then greatest(0, z.over - z.before)
                        else greatest(0, least(z.amount - z.so_far, z.over - z.before)) end)::numeric(12, 2)
from z
where z.amount > 0 or z.last
$$;
revoke all on function public.fee_due_parts(date, uuid, uuid) from public;

create or replace function public.fee_due_steps(p_upto date, p_family uuid default null, p_plan uuid default null)
returns table (tenant_id uuid, family_id uuid, plan_id uuid, due_on date, amount numeric, paid numeric)
language sql stable set search_path = public, pg_temp as $$
  select s.tenant_id, s.family_id, s.plan_id, s.due_on, sum(s.amount)::numeric(12, 2), sum(s.paid)::numeric(12, 2)
  from fee_due_parts(p_upto, p_family, p_plan) s
  group by s.tenant_id, s.family_id, s.plan_id, s.due_on
$$;

-- What is left of each charge that stands (not a reversal, not reversed, above 0): its part's money fills its charges in the order they were raised.
create or replace function public.fee_lines_left(p_upto date, p_family uuid)
returns table (charge_id uuid, child_id uuid, plan_id uuid, due_on date, care boolean, amount numeric, left_to_pay numeric)
language sql stable set search_path = public, pg_temp as $$
  with live as (
    select c.id, c.child_id, c.plan_id, c.due_on, c.amount, (c.care_booking_id is not null or c.club_place_id is not null) as care, c.created_at
    from fee_charge c
    where c.family_id = p_family and c.amount > 0 and c.reverses is null and not exists (select 1 from fee_charge r where r.reverses = c.id)
  ), run as (
    select l.*, sum(l.amount) over (partition by l.plan_id, l.due_on, l.care order by l.created_at, l.id) as upto,
           sum(l.amount) over (partition by l.plan_id, l.due_on, l.care) as whole
    from live l
  )
  select r.id, r.child_id, r.plan_id, r.due_on, r.care, r.amount,
         least(r.amount, greatest(0, r.upto - (r.whole - greatest(0, coalesce(s.amount - s.paid, 0)))))::numeric(12, 2)
  from run r left join fee_due_parts(p_upto, p_family) s on s.plan_id = r.plan_id and s.due_on = r.due_on and s.care = r.care
$$;
revoke all on function public.fee_lines_left(date, uuid) from public;

do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('grant execute on function public.fee_due_parts(date, uuid, uuid), public.fee_lines_left(date, uuid) to %I', r);
    end if;
  end loop;
end $$;

-- What a payment clears on its receipt, once a family has paid for daycare on its own: what is left, daycare and clubs first when it is for them.
create or replace function internal.receipt_applied_left(p_family uuid, p_amount numeric, p_care boolean) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with owed as (
    select l.*, c.label, (coalesce(p_care, false) and l.care) as first,
           sum(l.left_to_pay) over (order by (coalesce(p_care, false) and l.care) desc, l.due_on, c.created_at, c.id) as ends
    from fee_lines_left('infinity', p_family) l join fee_charge c on c.id = l.charge_id where l.left_to_pay > 0
  ), slices as (
    select o.*, (least(o.ends, p_amount) - (o.ends - o.left_to_pay))::numeric(12, 2) as part from owed o
  )
  select coalesce((select jsonb_agg(jsonb_build_object('charge_id', s.charge_id, 'child_id', s.child_id, 'label', s.label, 'due_on', s.due_on,
                                                       'amount', s.part, 'year', (select fp.year_label from fee_plan fp where fp.id = s.plan_id))
                                    order by s.ends) from slices s where s.part > 0), '[]'::jsonb)
         || case when p_amount > coalesce((select sum(left_to_pay) from owed), 0)
                 then jsonb_build_array(jsonb_build_object('label', 'Advance', 'amount', (p_amount - coalesce((select sum(left_to_pay) from owed), 0))::numeric(12, 2)))
                 else '[]'::jsonb end
$$;
revoke all on function internal.receipt_applied_left(uuid, numeric, boolean) from public;

CREATE OR REPLACE FUNCTION internal.fee_payment_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  s jsonb;
  fy text;
  nxt integer;
  before numeric;
begin
  if num_nonnulls(new.receipt_no, new.receipt_fy, new.receipt_seq, new.receipt_words, new.receipt_applied,
                  new.receipt_balance_after) > 0 then
    raise exception 'a receipt is made by the database when its payment is recorded, never written by hand';
  end if;
  if new.amount <= 0 or new.route = 'brought_forward' then  -- a reversal, or money brought forward (ADR 0177): no receipt
    return new;
  end if;
  select value into s from config where tenant_id = new.tenant_id and key = 'fees.receipts';
  if s is null or new.paid_on < coalesce((s ->> 'from')::date, '-infinity'::date) then
    return new;
  end if;
  fy := internal.financial_year(new.paid_on);
  -- one writer per school and year at a time: the number read here is the number written, or neither happens
  perform pg_advisory_xact_lock(hashtextextended('fee_receipt:' || new.tenant_id || ':' || fy, 0));
  -- the first number continues the paper book, once: only in the year receipts were switched on
  select coalesce(max(p.receipt_seq) + 1,
                  case when fy = internal.financial_year(coalesce((s ->> 'from')::date, new.paid_on))
                       then greatest(coalesce((s ->> 'first_number')::int, 1), 1) else 1 end) into nxt
  from fee_payment p where p.tenant_id = new.tenant_id and p.receipt_fy = fy and p.receipt_no is not null;
  select coalesce(sum(p.amount), 0) into before from fee_payment p where p.family_id = new.family_id;
  new.receipt_fy := fy;
  new.receipt_seq := nxt;
  new.receipt_no := coalesce(nullif(btrim(s ->> 'prefix'), ''), 'R') || '/' || fy || '/' || to_char(nxt, 'FM0000');
  new.receipt_words := internal.rupees_in_words(new.amount);
  -- once a payment is for daycare and clubs, money no longer runs down one list: what this one clears is what is left (ADR 0283)
  new.receipt_applied := case
    when new.covers is not null or exists (select 1 from fee_payment p where p.family_id = new.family_id and p.covers is not null)
      then internal.receipt_applied_left(new.family_id, new.amount, new.covers = 'care')
    else internal.receipt_applied(new.family_id, new.amount, before) end;
  new.receipt_balance_after := ((select coalesce(sum(c.amount), 0) from fee_charge c where c.family_id = new.family_id)
                                - before - new.amount)::numeric(12, 2);
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.payment_claim_decide(p_tenant uuid, p_claim uuid, p_accept boolean, p_amount numeric, p_reason text, p_actor text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare cl pii.payment_claim; pay uuid;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a decision says who made it';
  end if;
  select * into cl from pii.payment_claim where id = p_claim and tenant_id = p_tenant for update;
  if cl.id is null then
    raise exception 'no such claim at this school';
  elsif cl.status <> 'submitted' then
    raise exception 'a payment claim is decided once';
  end if;
  if p_accept then
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, note, recorded_by, covers)
    values (cl.tenant_id, cl.family_id, coalesce(p_amount, cl.amount), cl.paid_on, 'transfer', cl.reference,
            'Payment claim accepted', p_actor, cl.covers)
    returning id into pay;
    update pii.payment_claim set status = 'accepted', fee_payment_id = pay, decided_by = p_actor, decided_at = now(),
      updated_at = now() where id = cl.id;
  else
    if btrim(coalesce(p_reason, '')) = '' then
      raise exception 'a rejection says why, in words the parent reads';
    end if;
    update pii.payment_claim set status = 'rejected', reason = btrim(p_reason), decided_by = p_actor, decided_at = now(),
      updated_at = now() where id = cl.id;
  end if;
  return pay;
end $$;

-- A claim says what the money is for. The five-argument call of before still works (`p_covers` null).
drop function if exists pii.parent_claim_payment(uuid, numeric, date, text, uuid);
create or replace function pii.parent_claim_payment(p_parent uuid, p_amount numeric, p_paid_on date, p_reference text, p_screenshot uuid, p_covers text default null)
returns uuid language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare p public.parent; made uuid;
begin
  select * into p from public.parent where id = p_parent;
  if p.id is null then
    raise exception 'not a parent' using errcode = '42501';
  end if;
  insert into pii.payment_claim (tenant_id, family_id, parent_id, amount, paid_on, reference, screenshot_id, covers)
  values (p.tenant_id, p.family_id, p.id, p_amount, p_paid_on, btrim(coalesce(p_reference, '')), p_screenshot, p_covers)
  returning id into made;
  return made;
end $$;
revoke all on function pii.parent_claim_payment(uuid, numeric, date, text, uuid, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_claim_payment(uuid, numeric, date, text, uuid, text) to app_web;
  end if;
end $$;

CREATE OR REPLACE FUNCTION pii.parent_care(p_parent uuid, p_month date)
 RETURNS TABLE(child_id uuid, opens_on date, closes_on date, open boolean, opens_at time without time zone, closes_at time without time zone, step_minutes integer, rate numeric, rate_from_months integer, rate_to_months integer, booking_id uuid, status text, campus_id uuid, hours_a_day numeric, fee numeric, slots jsonb, paid text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pii', 'public', 'pg_temp'
AS $$
#variable_conflict use_column
declare me public.parent; win jsonb; today date; o date; c date;
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a month is named by its 1st';
  end if;
  select * into me from public.parent where id = p_parent;
  if me.id is null then
    return;
  end if;
  select value into win from public.config where tenant_id = me.tenant_id and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)';
  end if;
  today := internal.school_day(me.tenant_id, now());
  o := (p_month - interval '1 month')::date + ((win ->> 'opens_on_day')::int - 1);
  c := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);

  insert into public.access_log (tenant_id, actor, child_id, action)
  select me.tenant_id, 'parent ' || p_parent, fc.child_id, 'read_birthday'
  from public.family_child fc join public.child ch on ch.id = fc.child_id and ch.active
  where fc.family_id = me.family_id;

  return query
  with kids as (
    select fc.child_id,
           (extract(year from age(p_month - 1, pc.birthday)) * 12 + extract(month from age(p_month - 1, pc.birthday)))::int
             as months
    from public.family_child fc
    join public.child ch on ch.id = fc.child_id and ch.active
    left join pii.child pc on pc.child_id = fc.child_id
    where fc.family_id = me.family_id
  )
  select k.child_id, o, c, today between o and c, (win ->> 'opens_at')::time, (win ->> 'closes_at')::time,
         (win ->> 'step_minutes')::int, r.rupees_per_daily_hour, r.from_months, r.to_months,
         b.id, b.status, b.campus_id, b.hours_a_day, b.fee,
         (select coalesce(jsonb_agg(jsonb_build_object('weekday', s.weekday, 'starts_at', to_char(s.starts_at, 'HH24:MI'),
                                                       'ends_at', to_char(s.ends_at, 'HH24:MI'), 'from_on', s.from_on)
                                    order by s.weekday, s.starts_at), '[]'::jsonb)
          from public.care_booking_slot s where s.booking_id = b.id),
         case
           when line.id is null then null
           when (select l.left_to_pay from public.fee_lines_left('infinity', me.family_id) l where l.charge_id = line.id) <= 0 then 'paid'
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted')
             then 'checking'
           else 'not_paid'
         end
  from kids k
  left join lateral (
    select cr.rupees_per_daily_hour, cr.from_months, cr.to_months from public.care_rate cr
    where cr.tenant_id = me.tenant_id and cr.effective_from <= p_month and k.months is not null
      and cr.from_months <= k.months and (cr.to_months is null or k.months < cr.to_months)
    order by cr.effective_from desc, cr.from_months desc limit 1
  ) r on true
  left join lateral (
    select bk.* from public.care_booking bk
    where bk.child_id = k.child_id and bk.month = p_month
      and not exists (select 1 from public.care_booking n where n.supersedes = bk.id)
  ) b on true
  left join lateral (
    select fc2.id, fc2.due_on, fc2.created_at from public.fee_charge fc2
    where fc2.care_booking_id = b.id and fc2.kind = 'service'
      and not exists (select 1 from public.fee_charge x where x.reverses = fc2.id)
  ) line on true
  order by k.child_id;
end $$;

CREATE OR REPLACE FUNCTION pii.parent_care_status(p_parent uuid, p_month date)
 RETURNS TABLE(child_id uuid, grade text, open boolean, closes_on date, status text, campus text, hours_a_day numeric, fee numeric, paid text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pii', 'public', 'pg_temp'
AS $$
#variable_conflict use_column
declare me public.parent; win jsonb; today date; o date; c date;
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a month is named by its 1st';
  end if;
  select * into me from public.parent where id = p_parent;
  if me.id is null then
    return;
  end if;
  select value into win from public.config where tenant_id = me.tenant_id and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)';
  end if;
  today := internal.school_day(me.tenant_id, now());
  o := (p_month - interval '1 month')::date + ((win ->> 'opens_on_day')::int - 1);
  c := least((p_month - interval '1 month')::date + ((win ->> 'closes_on_day')::int - 1), p_month - 1);

  return query
  with kids as (
    select fc.child_id, ch.band from public.family_child fc
    join public.child_now ch on ch.id = fc.child_id and ch.active
    where fc.family_id = me.family_id
  )
  select k.child_id, g.name, today between o and c, c, b.status, cp.name, b.hours_a_day, b.fee,
         case
           when line.id is null then null
           when (select l.left_to_pay from public.fee_lines_left('infinity', me.family_id) l where l.charge_id = line.id) <= 0 then 'paid'
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted')
             then 'checking'
           else 'not_paid'
         end
  from kids k
  left join public.grade g on g.tenant_id = me.tenant_id and g.code = k.band
  left join lateral (
    select bk.* from public.care_booking bk
    where bk.child_id = k.child_id and bk.month = p_month
      and not exists (select 1 from public.care_booking n where n.supersedes = bk.id)
  ) b on true
  left join public.campus cp on cp.id = b.campus_id
  left join lateral (
    select fc2.id, fc2.due_on, fc2.created_at from public.fee_charge fc2
    where fc2.care_booking_id = b.id and fc2.kind = 'service'
      and not exists (select 1 from public.fee_charge x where x.reverses = fc2.id)
  ) line on true
  order by k.child_id;
end $$;

CREATE OR REPLACE FUNCTION public.care_late_fee_due(p_tenant uuid, p_booking uuid, p_on date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  b care_booking; line fee_charge; rate numeric; late integer; charged numeric;
begin
  if p_on is null then
    raise exception 'a late fee is worked out for a day';
  end if;
  select * into b from care_booking where id = p_booking and tenant_id = p_tenant;
  if b.id is null then
    raise exception 'not a booking of this school';
  elsif b.status <> 'booked' or exists (select 1 from care_booking n where n.supersedes = b.id) then
    raise exception 'a late fee is for the booking that stands, not a cancelled or changed one';
  end if;
  select c.* into line from fee_charge c
  where c.care_booking_id = b.id and c.kind = 'service' and not exists (select 1 from fee_charge x where x.reverses = c.id);
  if line.id is null or line.due_on <> b.month - 1 then
    return 0;
  end if;
  select (value #>> '{}')::numeric into rate from config where tenant_id = p_tenant and key = 'care.late_fee_per_day';
  if coalesce(rate, 0) <= 0 then
    return 0;
  end if;
  select count(*) into late from generate_series(b.month + 3, least(p_on, b.month + 9), interval '1 day') d
  where exists (select 1 from fee_lines_left(d::date, line.family_id) s where s.charge_id = line.id and s.left_to_pay > 0);
  select coalesce(sum(amount), 0) into charged from fee_charge
  where tenant_id = p_tenant and child_id = b.child_id and service_month = b.month and kind = 'late_fee';
  return greatest(0, late * rate - charged);
end $$;

-- The Pay page: the lines due now, and `coming`: those falling due by the end of next month, which a family may pay ahead (ADR 0248 item 3).
create or replace function pii.parent_pay(p_parent uuid) returns jsonb
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), owing as (
    select c.id, l.care, case when c.kind = 'service' then c.service when l.care then 'daycare' else 'school' end as service, c.label, pc.first_name,
           c.due_on, c.created_at, l.left_to_pay, c.due_on <= me.today as due,
           exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted'
                   and (cl.covers is null or l.care)) as checking
    from me cross join lateral public.fee_lines_left('infinity', me.family_id) l
    join public.fee_charge c on c.id = l.charge_id
    left join pii.child pc on pc.child_id = c.child_id
    where l.left_to_pay > 0 and c.due_on < (date_trunc('month', me.today) + interval '2 months')::date
  ), said as (
    select o.due, jsonb_agg(jsonb_build_object('charge_id', o.id, 'service', o.service, 'care', o.care, 'label', o.label, 'child_first_name', o.first_name,
             'due_on', o.due_on, 'amount', o.left_to_pay, 'state', case when o.checking then 'checking' else 'not_paid' end)
             order by o.due_on, o.created_at, o.id) as lines
    from owing o group by o.due
  )
  select jsonb_build_object(
    'pay_to', (select cf.value from public.config cf, me where cf.tenant_id = me.tenant_id and cf.key = 'fees.pay_to'),
    'family_ref', (select 'CS-' || upper(left(replace(me.family_id::text, '-', ''), 6)) from me),
    'lines', coalesce((select s.lines from said s where s.due), '[]'::jsonb),
    'coming', coalesce((select s.lines from said s where not s.due), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cl.id, 'amount', cl.amount, 'paid_on', cl.paid_on, 'reference', cl.reference,
               'status', cl.status, 'reason', cl.reason, 'created_at', cl.created_at)
             order by cl.created_at desc, cl.id)
      from pii.payment_claim cl, me where cl.family_id = me.family_id), '[]'::jsonb))
  from me
$$;

-- What a family owes now and next: the same split, so money paid ahead for daycare never hides a school fee that is due.
create or replace function pii.parent_account(p_parent uuid)
returns table (owed numeric, paid numeric, balance numeric, due_now numeric, next_due date, next_amount numeric)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p where p.id = p_parent
  ), steps as materialized (
    select s.due_on, sum(greatest(s.amount - s.paid, 0)) as rest from me cross join lateral public.fee_due_steps('infinity', me.family_id) s group by s.due_on
  )
  select a.owed, a.paid, a.balance,
         coalesce((select sum(s.rest) from steps s where s.due_on <= me.today), 0)::numeric(12, 2),
         n.due_on, n.rest::numeric(12, 2)
  from me
  join public.fee_account a on a.family_id = me.family_id
  left join lateral (select s.due_on, s.rest from steps s where s.due_on > me.today and s.rest > 0 order by s.due_on limit 1) n on true
$$;

-- The founders' split of a payment (ADR 0282) follows the same rule: money for daycare and clubs goes to those charges first. Only that order is new.
create or replace function internal.finance_settle(p_family uuid, p_opening boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; c record; v_left numeric; v_take numeric; v_day date; v_today date; v_fresh uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('finance_settle:' || p_family, 0));
  select coalesce(internal.school_day(f.tenant_id, now()), current_date) into v_today from family f where f.id = p_family;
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

select internal.apply_conventions();
