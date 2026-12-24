-- ADR 0296 (Nimish, 24 Dec 2026: "can we separate out fees and transport and daycare everywhere - in terms of representation, pending fees,
-- receipts etc."; on the card, "Separate receipts"). A family's money is four accounts: school fees, transport, daycare and clubs.
--
--   * `fee_service`: which of the four a charge is, by the same rule as the founders' books (ADR 0282). `fee_covers`: what a payment can be for:
--     school, transport, or care (daycare and clubs together, ADR 0283).
--   * `fee_payment.covers` may now also be 'school' or 'transport', and may stand beside the year (`plan_id`).
--     `fee_payment.part_of`: one transfer, cheque or cash payment that is for several of the three is one row each, so each has its own receipt;
--     the others name the first. What came to the bank is the first and its parts together (`fee_transfer_amount`).
--   * `fee_due_parts`: the split of ADR 0161/0283 with each due date's step in four parts. Money that does not say what it is for is placed first,
--     exactly as before; money that does then fills what is still owed for it (its year first), oldest first; what is left over goes to the
--     oldest charge. `fee_due_steps` stays its sum.
--   * `fee_payment_add`: the one way a payment is recorded. Not told what it is for, it is shared out over the oldest charges, a row for each.
--   * The receipts already issued are not touched: their number, lines and words are what they were. A payment from before says no `covers`.
-- Written to run twice.

create or replace function public.fee_service(p_service text, p_booking uuid, p_club uuid, p_transport uuid) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when p_service = 'daycare' or p_booking is not null then 'daycare'
              when p_service = 'after_school' or p_club is not null then 'clubs'
              when p_service = 'transport' or p_transport is not null then 'transport'
              else 'school' end
$$;
create or replace function public.fee_covers(p_service text) returns text
language sql immutable set search_path = public, pg_temp as $$ select case when p_service in ('daycare', 'clubs') then 'care' else p_service end $$;

alter table fee_payment add column if not exists part_of uuid references fee_payment(id);
create index if not exists fee_payment_part_idx on fee_payment (part_of) where part_of is not null;
alter table fee_payment add column if not exists receipt_covers text;
alter table fee_payment drop constraint if exists fee_payment_covers_check;
alter table fee_payment add constraint fee_payment_covers_check check (covers in ('school', 'transport', 'care'));
alter table pii.payment_claim drop constraint if exists payment_claim_covers_check;
alter table pii.payment_claim add constraint payment_claim_covers_check check (covers in ('school', 'transport', 'care'));
comment on column fee_payment.covers is 'what the money is for: school (school fees), transport, care (daycare and clubs) (ADR 0296); null: the year it names, else the oldest charge first.';
comment on column fee_payment.part_of is 'the first row of the same transfer, cheque or cash payment, when it was for more than one of school fees, transport, daycare and clubs (ADR 0296).';
comment on column fee_payment.receipt_covers is 'what its receipt is titled for and its balance is of; null on a receipt from before 24 Dec 2026, whose balance is the whole family''s (ADR 0296).';
comment on column pii.payment_claim.covers is 'what the parent says the money is for: school, transport, care (daycare and clubs) (ADR 0296); null: all of it.';

-- a result's columns can only change by making the function again
drop function if exists public.fee_due_parts(date, uuid, uuid) cascade;
drop function if exists public.fee_lines_left(date, uuid);
create function public.fee_due_parts(p_upto date, p_family uuid default null, p_plan uuid default null)
returns table (tenant_id uuid, family_id uuid, plan_id uuid, due_on date, care boolean, amount numeric, paid numeric, service text)
language sql stable set search_path = public, pg_temp as $$
with b as (
  select c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on, sum(c.amount) as net,
         coalesce(sum(c.amount) filter (where v.service = 'daycare'), 0) as net_daycare,
         coalesce(sum(c.amount) filter (where v.service = 'clubs'), 0) as net_clubs,
         coalesce(sum(c.amount) filter (where v.service = 'transport'), 0) as net_transport
  from fee_charge c join fee_plan p on p.id = c.plan_id left join fee_charge o on o.id = c.reverses
  -- a reversal is of its charge's service
  cross join lateral (select fee_service(coalesce(o.service, c.service), coalesce(o.care_booking_id, c.care_booking_id),
                                         coalesce(o.club_place_id, c.club_place_id), coalesce(o.transport_place_id, c.transport_place_id)) as service) v
  where p_family is null or c.family_id = p_family
  group by c.tenant_id, c.family_id, c.plan_id, p.starts_on, c.due_on
), y as (
  select b.*,
         sum(greatest(b.net, 0)) over (partition by b.family_id, b.plan_id order by b.due_on) as pos_cum,
         -sum(least(b.net, 0)) over (partition by b.family_id, b.plan_id) as credit
  from b
), t as (
  select y.*, greatest(0, y.pos_cum - y.credit) - greatest(0, y.pos_cum - greatest(y.net, 0) - y.credit) as amount from y
), s as (
  -- each step in four parts that add up to it (a benefit comes off the school fees first); `turn`: which is filled first on one day
  select t.tenant_id, t.family_id, t.plan_id, t.starts_on, t.due_on, v.service, v.turn, fee_covers(v.service) as covers, v.amount
  from t
  cross join lateral (select least(greatest(t.net_daycare, 0), t.amount) as n) a
  cross join lateral (select least(greatest(t.net_clubs, 0), t.amount - a.n) as n) c
  cross join lateral (select least(greatest(t.net_transport, 0), t.amount - a.n - c.n) as n) r
  cross join lateral (values ('daycare', 1, a.n), ('clubs', 2, c.n), ('transport', 3, r.n), ('school', 4, t.amount - a.n - c.n - r.n)) v (service, turn, amount)
  where v.amount > 0 or v.service = 'school'
), pays as (
  select p.family_id, p.plan_id, p.covers, p.amount
  from fee_payment p
  where p.reverses is null and not exists (select 1 from fee_payment r where r.reverses = p.id)
    and p.paid_on <= p_upto and (p_family is null or p.family_id = p_family)
), directed as (
  select family_id, plan_id, sum(amount) as d from pays where plan_id is not null and covers is null group by family_id, plan_id
), d as (
  -- 1. a payment for a year, not saying what for, fills that year's steps, oldest first
  select s.*,
         greatest(0, least(s.amount, coalesce(x.d, 0) - coalesce(sum(s.amount) over (partition by s.family_id, s.plan_id
           order by s.due_on, s.turn rows between unbounded preceding and 1 preceding), 0))) as dpaid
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
         k.dpaid + greatest(0, least(k.amount - k.dpaid, coalesce(pool.rest, 0) - coalesce(sum(k.amount - k.dpaid) over (partition by k.family_id
           order by k.later, k.due_on, k.starts_on, k.plan_id, k.turn rows between unbounded preceding and 1 preceding), 0))) as gpaid,
         row_number() over (partition by k.family_id
                            order by k.later desc, k.due_on desc, k.starts_on desc, k.plan_id desc, k.turn desc) = 1 as last
  from k left join pool on pool.family_id = k.family_id
), named as (
  select family_id, plan_id, covers, sum(amount) as d from pays where covers is not null group by family_id, plan_id, covers
), h as (
  -- 3. a payment for one of the three in a year fills what is still owed for it there, oldest first: never a line already paid
  select g.*,
         g.gpaid + greatest(0, least(g.amount - g.gpaid, coalesce(x.d, 0) - coalesce(sum(g.amount - g.gpaid) over (partition by g.family_id, g.plan_id, g.covers
           order by g.due_on, g.turn rows between unbounded preceding and 1 preceding), 0))) as hpaid
  from g left join named x on x.family_id = g.family_id and x.plan_id = g.plan_id and x.covers = g.covers
), spare as (
  select n.family_id, n.covers,
         sum(n.d - coalesce((select sum(h.hpaid - h.gpaid) from h where h.family_id = n.family_id and h.plan_id = n.plan_id and h.covers = n.covers), 0)) as rest
  from named n group by n.family_id, n.covers
), c as (
  -- 4. and one that names no year, or was more than its year owed, what is still owed for it in any year
  select h.*,
         h.hpaid + greatest(0, least(h.amount - h.hpaid, coalesce(x.rest, 0) - coalesce(sum(h.amount - h.hpaid) over (partition by h.family_id, h.covers
           order by h.later, h.due_on, h.starts_on, h.plan_id, h.turn rows between unbounded preceding and 1 preceding), 0))) as so_far
  from h left join spare x on x.family_id = h.family_id and x.covers = h.covers
), r as (
  select c.*,
         coalesce((select sum(p.amount) from pays p where p.family_id = c.family_id), 0) - sum(c.so_far) over (partition by c.family_id) as over
  from c
), z as (
  select r.*, coalesce(sum(r.amount - r.so_far) over (partition by r.family_id order by r.later, r.due_on, r.starts_on, r.plan_id, r.turn
                rows between unbounded preceding and 1 preceding), 0) as before
  from r
)
-- 5. what is left over fills whatever is still owed, oldest first; beyond every step it is credit on the last
select z.tenant_id, z.family_id, z.plan_id, z.due_on, z.covers = 'care',
       z.amount::numeric(12, 2),
       (z.so_far + case when z.last then greatest(0, z.over - z.before)
                        else greatest(0, least(z.amount - z.so_far, z.over - z.before)) end)::numeric(12, 2),
       z.service
from z
where z.amount > 0 or z.last
$$;
revoke all on function public.fee_due_parts(date, uuid, uuid) from public;

-- What is left of each charge that stands (not a reversal, not reversed, above 0): its part's money fills its charges in the order they were raised.
create function public.fee_lines_left(p_upto date, p_family uuid)
returns table (charge_id uuid, child_id uuid, plan_id uuid, due_on date, care boolean, amount numeric, left_to_pay numeric, service text)
language sql stable set search_path = public, pg_temp as $$
  with live as (
    select c.id, c.child_id, c.plan_id, c.due_on, c.amount, fee_service(c.service, c.care_booking_id, c.club_place_id, c.transport_place_id) as service, c.created_at
    from fee_charge c
    where c.family_id = p_family and c.amount > 0 and c.reverses is null and not exists (select 1 from fee_charge r where r.reverses = c.id)
  ), run as (
    select l.*, sum(l.amount) over (partition by l.plan_id, l.due_on, l.service order by l.created_at, l.id) as upto,
           sum(l.amount) over (partition by l.plan_id, l.due_on, l.service) as whole
    from live l
  )
  select r.id, r.child_id, r.plan_id, r.due_on, fee_covers(r.service) = 'care', r.amount,
         least(r.amount, greatest(0, r.upto - (r.whole - greatest(0, coalesce(s.amount - s.paid, 0)))))::numeric(12, 2), r.service
  from run r left join fee_due_parts(p_upto, p_family) s on s.plan_id = r.plan_id and s.due_on = r.due_on and s.service = r.service
$$;
revoke all on function public.fee_lines_left(date, uuid) from public;

-- The steps of the desk's lists, each of the four on its own.
create or replace view fee_service_step with (security_invoker = true) as
select s.tenant_id, s.family_id, s.plan_id, s.service, s.due_on, s.amount, s.paid from fee_due_parts('infinity') s;

-- What came in as one transfer, cheque or cash payment: its first row and the parts that name it.
create or replace function public.fee_transfer_amount(p_payment uuid) returns numeric
language sql stable set search_path = public, pg_temp as $$
  select sum(p.amount)::numeric(12, 2) from fee_payment p where p.id = p_payment or p.part_of = p_payment
$$;
revoke all on function public.fee_transfer_amount(uuid) from public;

-- A bank line is a whole transfer, so it is matched to the first row when the transfer was for more than one thing.
create or replace function internal.fee_bank_match_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.payment_id is not null and not exists (
    select 1 from fee_payment p join pii.fee_bank_line l on l.id = new.line_id
    where p.id = new.payment_id and p.reverses is null and p.part_of is null and p.route in ('transfer', 'cheque') and fee_transfer_amount(p.id) = l.amount
      and p.tenant_id = l.tenant_id
      and not exists (select 1 from fee_payment r where r.reverses = p.id)
  ) then
    raise exception 'a bank line matches one standing payment of the same amount, by transfer or cheque';
  end if;
  return new;
end $$;

-- What a payment clears on its receipt, now that money no longer runs down one list: what is left, what it is for first, then its year.
drop function if exists internal.receipt_applied_left(uuid, numeric, boolean);
create or replace function internal.receipt_applied_left(p_family uuid, p_amount numeric, p_covers text, p_plan uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with owed as (
    select l.*, c.label,
           sum(l.left_to_pay) over (order by (fee_covers(l.service) = p_covers) desc nulls last, (l.plan_id = p_plan) desc nulls last, l.due_on, c.created_at, c.id) as ends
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
revoke all on function internal.receipt_applied_left(uuid, numeric, text, uuid) from public;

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
                  new.receipt_balance_after, new.receipt_covers) > 0 then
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
  -- once a payment says what it is for, money no longer runs down one list: what this one clears is what is left (ADR 0283, 0296)
  new.receipt_applied := case
    when new.covers is not null or exists (select 1 from fee_payment p where p.family_id = new.family_id and p.covers is not null)
      then internal.receipt_applied_left(new.family_id, new.amount, new.covers, new.plan_id)
    else internal.receipt_applied(new.family_id, new.amount, before) end;
  -- a receipt for one of the three says what is still to pay of that one, never of the others
  new.receipt_covers := new.covers;
  new.receipt_balance_after := (case
    when new.covers is not null then greatest(0, (select coalesce(sum(l.left_to_pay), 0) from fee_lines_left('infinity', new.family_id) l
                                                  where fee_covers(l.service) = new.covers) - new.amount)
    else (select coalesce(sum(c.amount), 0) from fee_charge c where c.family_id = new.family_id) - before - new.amount end)::numeric(12, 2);
  return new;
end $$;

-- The founders' split of a payment (ADR 0282) follows the same rule. Only that order is new.
CREATE OR REPLACE FUNCTION internal.finance_settle(p_family uuid, p_opening boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
             order by (fee_covers(fee_service(w.service, w.care_booking_id, w.club_place_id, w.transport_place_id)) = p.covers) desc nulls last,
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

-- A child's daycare reads "checking" only while a payment that may be for daycare is being checked, never one for school fees or transport.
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
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted' and coalesce(cl.covers, 'care') = 'care')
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
           when exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted' and coalesce(cl.covers, 'care') = 'care')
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

-- The one way a payment is recorded. `p_covers`: what it is for. Not said, the money goes to what is owed, oldest first (of `p_plan`'s year first,
-- when one is named), and is written as a row, with its receipt, for each of school fees, transport, and daycare and clubs that it reaches; what is
-- beyond everything owed stays with the school fees, else with the last. Answers the first row's id: the others name it (`part_of`).
create or replace function public.fee_payment_add(p_tenant uuid, p_family uuid, p_amount numeric, p_paid_on date, p_route text, p_reference text,
  p_bank text, p_note text, p_actor text, p_plan uuid default null, p_covers text default null) returns uuid
language plpgsql set search_path = public, pg_temp as $$
declare first uuid; made uuid; r record;
begin
  if not exists (select 1 from family f where f.id = p_family and f.tenant_id = p_tenant) then
    return null;
  end if;
  -- the lock every payment of a family takes (internal.finance_family_first), taken before what is owed is read
  perform pg_advisory_xact_lock(hashtextextended('finance_settle:' || p_family, 0));
  for r in
    with owed as (
      select fee_covers(l.service) as covers, l.left_to_pay,
             sum(l.left_to_pay) over (order by (l.plan_id = p_plan) desc nulls last, l.due_on, v.turn, c.created_at, c.id) as ends
      from fee_lines_left('infinity', p_family) l join fee_charge c on c.id = l.charge_id
      cross join lateral (select array_position(array['daycare', 'clubs', 'transport', 'school'], l.service) as turn) v
      where p_covers is null and l.left_to_pay > 0
    ), part as (
      select o.covers, sum(least(o.ends, p_amount) - (o.ends - o.left_to_pay)) as amount, max(o.ends) as ends
      from owed o where o.ends - o.left_to_pay < p_amount group by o.covers
    ), whole as (
      select t.covers, t.amount + case when row_number() over (order by (t.covers = 'school') desc, t.ends desc) = 1
                                       then p_amount - sum(t.amount) over () else 0 end as amount
      from part t
    )
    select w.covers, w.amount, array_position(array['school', 'transport', 'care'], w.covers) as at from whole w
    union all
    select p_covers, p_amount, 1 where not exists (select 1 from whole)
    order by 3
  loop
    insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, bank, note, recorded_by, plan_id, covers, part_of)
    values (p_tenant, p_family, r.amount, p_paid_on, p_route, nullif(btrim(p_reference), ''), nullif(btrim(p_bank), ''), p_note, p_actor, p_plan, r.covers, first)
    returning id into made;
    first := coalesce(first, made);
  end loop;
  return first;
end $$;
revoke all on function public.fee_payment_add(uuid, uuid, numeric, date, text, text, text, text, text, uuid, text) from public;

create or replace function public.payment_claim_decide(p_tenant uuid, p_claim uuid, p_accept boolean, p_amount numeric, p_reason text, p_actor text)
returns uuid language plpgsql set search_path = public, pg_temp as $$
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
    pay := fee_payment_add(cl.tenant_id, cl.family_id, coalesce(p_amount, cl.amount), cl.paid_on, 'transfer', cl.reference, null,
                           'Payment claim accepted', p_actor, null, cl.covers);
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

-- ------------------------------------------------------------------ receipts say what they are for

-- What a receipt's lines are of, for one issued before payments said so: read from its own lines, written nowhere.
create or replace function public.fee_receipt_services(p_covers text, p_applied jsonb) returns text[]
language sql stable set search_path = public, pg_temp as $$
  select case when p_covers is not null then array[p_covers] else (
    select coalesce(array_agg(distinct fee_covers(fee_service(c.service, c.care_booking_id, c.club_place_id, c.transport_place_id))), '{}')
    from jsonb_array_elements(p_applied) x join fee_charge c on c.id = (x ->> 'charge_id')::uuid) end
$$;
revoke all on function public.fee_receipt_services(text, jsonb) from public;

create or replace view fee_receipt with (security_invoker = true) as
select p.tenant_id, p.id as payment_id, p.family_id, p.receipt_no, p.receipt_fy, p.receipt_seq, p.amount,
       p.receipt_words, p.paid_on, p.route, p.reference, p.bank, p.receipt_applied, p.receipt_balance_after,
       p.recorded_by, p.created_at as issued_at,
       case when r.id is not null or e.event = 'bounced' then 'cancelled'
            when p.route = 'cheque' and e.event is null then 'cheque_waiting'
            else 'issued' end as status,
       case when e.event = 'bounced' then 'bounced' when r.id is not null then 'reversed' end as cancelled_why,
       case when e.event = 'bounced' then e.on_date when r.id is not null then r.paid_on end as cancelled_on,
       null::text as basis, null::date as known_by,
       p.receipt_covers as covers, fee_receipt_services(p.covers, p.receipt_applied) as services
from fee_payment p
left join fee_payment r on r.reverses = p.id
left join fee_cheque_event e on e.payment_id = p.id
where p.receipt_no is not null
union all
select p.tenant_id, p.id, p.family_id, x.receipt_no, x.receipt_fy, x.receipt_seq, p.amount,
       x.receipt_words, p.paid_on, p.route,
       case when x.basis is null then p.reference end, case when x.basis is null then p.bank end,
       x.receipt_applied, null::numeric(12, 2), p.recorded_by, x.created_at,
       case when r.id is not null or e.event = 'bounced' then 'cancelled'
            when p.route = 'cheque' and e.event is null then 'cheque_waiting'
            else 'issued' end,
       case when e.event = 'bounced' then 'bounced' when r.id is not null then 'reversed' end,
       case when e.event = 'bounced' then e.on_date when r.id is not null then r.paid_on end,
       x.basis, x.known_by, null::text, fee_receipt_services(p.covers, x.receipt_applied)
from fee_receipt_earlier x
join fee_payment p on p.id = x.payment_id
left join fee_payment r on r.reverses = p.id
left join fee_cheque_event e on e.payment_id = p.id;

drop function if exists pii.parent_receipts(uuid, text);
create function pii.parent_receipts(p_parent uuid, p_receipt_no text default null)
returns table (receipt_no text, amount numeric, receipt_words text, paid_on date, route text, reference text,
               receipt_applied jsonb, receipt_balance_after numeric, status text, cancelled_why text,
               cancelled_on date, issued_at timestamptz, basis text, known_by date, covers text, services text[])
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select r.receipt_no, r.amount, r.receipt_words, r.paid_on, r.route, r.reference, r.receipt_applied,
         r.receipt_balance_after, r.status, r.cancelled_why, r.cancelled_on, r.issued_at, r.basis, r.known_by, r.covers, r.services
  from public.parent pa join public.fee_receipt r on r.family_id = pa.family_id
  where pa.id = p_parent and (p_receipt_no is null or r.receipt_no = p_receipt_no)
  order by r.issued_at desc, r.receipt_seq desc
$$;
revoke all on function pii.parent_receipts(uuid, text) from public;

drop function if exists pii.parent_statement(uuid);
create function pii.parent_statement(p_parent uuid)
returns table (id uuid, on_date date, entry text, label text, child_first_name text, year_label text, route text,
               receipt_no text, charged numeric, paid numeric, balance numeric, due boolean, services text[])
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), lines as (
    select c.id, c.due_on as on_date, 'charge'::text as entry, c.label, pc.first_name as child_first_name,
           fp.year_label, null::text as route, null::text as receipt_no, c.amount as charged, 0::numeric as paid,
           c.created_at, array[public.fee_service(c.service, c.care_booking_id, c.club_place_id, c.transport_place_id)] as services
    from me join public.fee_charge c on c.family_id = me.family_id
    join public.fee_plan fp on fp.id = c.plan_id
    left join pii.child pc on pc.child_id = c.child_id
    where c.reverses is null and not exists (select 1 from public.fee_charge y where y.reverses = c.id)
    union all
    select p.id, p.paid_on, 'payment', null, null, null, p.route,
           coalesce(p.receipt_no, (select x.receipt_no from public.fee_receipt_earlier x where x.payment_id = p.id)),
           0, p.amount, p.created_at,
           public.fee_receipt_services(p.covers, coalesce(p.receipt_applied, (select x.receipt_applied from public.fee_receipt_earlier x where x.payment_id = p.id), '[]'))
    from me join public.fee_payment p on p.family_id = me.family_id
    where p.reverses is null and not exists (select 1 from public.fee_payment y where y.reverses = p.id)
  )
  select l.id, l.on_date, l.entry, l.label, l.child_first_name, l.year_label, l.route, l.receipt_no,
         l.charged::numeric(12, 2), l.paid::numeric(12, 2),
         sum(l.charged - l.paid) over (order by l.on_date, l.entry = 'payment', l.created_at, l.id)::numeric(12, 2),
         l.on_date <= (select today from me), l.services
  from lines l
  order by l.on_date, l.entry = 'payment', l.created_at, l.id
$$;
revoke all on function pii.parent_statement(uuid) from public;

-- ------------------------------------------------------------------ the parent's accounts

-- The parent's money, one account per fee year and service: what it comes to, what is paid, what is due by the school's today and what falls next.
create or replace function pii.parent_fee_accounts(p_parent uuid)
returns table (year_label text, service text, owed numeric, paid numeric, due_now numeric, next_due date, next_amount numeric)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p where p.id = p_parent
  ), part as materialized (
    select s.*, me.today, greatest(s.amount - s.paid, 0) as rest from me cross join lateral public.fee_due_parts('infinity', me.family_id) s
  ), acc as (
    select t.plan_id, t.service, sum(t.amount) as owed, sum(t.paid) as paid, sum(t.rest) filter (where t.due_on <= t.today) as due_now,
           min(t.due_on) filter (where t.due_on > t.today and t.rest > 0) as next_due
    from part t group by t.plan_id, t.service
  )
  select fp.year_label, a.service, a.owed::numeric(12, 2), a.paid::numeric(12, 2), coalesce(a.due_now, 0)::numeric(12, 2), a.next_due,
         (select t.rest from part t where t.plan_id = a.plan_id and t.service = a.service and t.due_on = a.next_due)::numeric(12, 2)
  from acc a join public.fee_plan fp on fp.id = a.plan_id
  where a.owed <> 0 or a.paid <> 0
  order by fp.starts_on, array_position(array['school', 'transport', 'daycare', 'clubs'], a.service)
$$;
revoke all on function pii.parent_fee_accounts(uuid) from public;

-- The Pay page: the lines due now, and `coming`: those falling due by the end of next month, which a family may pay ahead (ADR 0248 item 3).
create or replace function pii.parent_pay(p_parent uuid) returns jsonb
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), owing as (
    select c.id, l.care, public.fee_covers(l.service) as covers, l.service as account, case when c.kind = 'service' then c.service when l.service = 'clubs' then 'after_school' else l.service end as service, c.label, pc.first_name,
           c.due_on, c.created_at, l.left_to_pay, c.due_on <= me.today as due,
           exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted'
                   and (cl.covers is null or cl.covers = public.fee_covers(l.service))) as checking
    from me cross join lateral public.fee_lines_left('infinity', me.family_id) l
    join public.fee_charge c on c.id = l.charge_id
    left join pii.child pc on pc.child_id = c.child_id
    where l.left_to_pay > 0 and c.due_on < (date_trunc('month', me.today) + interval '2 months')::date
  ), said as (
    select o.due, jsonb_agg(jsonb_build_object('charge_id', o.id, 'service', o.service, 'care', o.care, 'covers', o.covers, 'account', o.account, 'label', o.label, 'child_first_name', o.first_name,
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
               'status', cl.status, 'covers', cl.covers, 'reason', cl.reason, 'created_at', cl.created_at)
             order by cl.created_at desc, cl.id)
      from pii.payment_claim cl, me where cl.family_id = me.family_id), '[]'::jsonb))
  from me
$$;

-- ------------------------------------------------------------------ grants

do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('grant execute on function public.fee_due_parts(date, uuid, uuid), public.fee_lines_left(date, uuid), public.fee_transfer_amount(uuid),'
                     ' public.fee_service(text, uuid, uuid, uuid), public.fee_covers(text), public.fee_receipt_services(text, jsonb), pii.parent_receipts(uuid, text),'
                     ' public.fee_payment_add(uuid, uuid, numeric, date, text, text, text, text, text, uuid, text) to %I', r);
      execute format('grant select on fee_service_step to %I', r);
    end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_statement(uuid), pii.parent_fee_accounts(uuid) to app_web;
  end if;
end $$;
