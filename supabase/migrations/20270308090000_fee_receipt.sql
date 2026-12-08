-- Every payment gets a numbered receipt (SO-receipt, ADR 0165).
--
-- A receipt is not a table of its own: it is the payment, which is already never changed (fee_payment_append_only).
-- `fee_payment` gains six nullable columns that a BEFORE INSERT trigger fills from the row being written, so a
-- receipt exists the moment its payment does, through every door (the desk, the bulk upload, an accepted daycare
-- claim), and can never be edited afterwards:
--   * receipt_fy        '26-27': the financial year (April to March) of paid_on
--   * receipt_seq       1, 2, 3 … within the school and that year, gapless, never reused (a rolled-back insert takes
--                       its number back with it: the next number is read under a lock, inside the same transaction)
--   * receipt_no        '<prefix>/<fy>/<seq, four digits>', e.g. R/26-27/0042
--   * receipt_words     the amount in Indian words, 'Rupees seventy-four thousand five hundred only'
--   * receipt_applied   what the payment paid, oldest charge first: [{charge_id, child_id, label, due_on, amount}],
--                       and {"label": "Advance", amount} for any amount beyond every charge. Kept as it was that day.
--   * receipt_balance_after  the family's balance (fee_account) after this payment
--
-- Switched on by a setting, not by this file: config `fees.receipts` = {"prefix": "R", "from": "YYYY-MM-DD",
-- "first_number": 1}. With no setting, or for a payment dated before `from`, nothing is issued; so merging this
-- changes nothing on live until the office chooses the prefix and the first number (ADR 0165, open question 1).
-- A reversal (a negative payment) never gets a receipt. Whether a receipt stands, waits on a cheque or is cancelled
-- is never stored: `fee_receipt` (a view) works it out from the reversal and the cheque's event.
--
-- ADDITIVE ONLY: six nullable columns, two checks, two partial unique indexes, six functions, a trigger and a view.

alter table fee_payment add column if not exists receipt_fy text;
alter table fee_payment add column if not exists receipt_seq integer;
alter table fee_payment add column if not exists receipt_no text;
alter table fee_payment add column if not exists receipt_words text;
alter table fee_payment add column if not exists receipt_applied jsonb;
alter table fee_payment add column if not exists receipt_balance_after numeric(12, 2);

do $$ begin
  if not exists (select from pg_constraint where conname = 'fee_payment_receipt_whole') then
    alter table fee_payment add constraint fee_payment_receipt_whole check (
      (receipt_no is null) = (receipt_fy is null) and (receipt_no is null) = (receipt_seq is null)
      and (receipt_no is null) = (receipt_words is null) and (receipt_no is null) = (receipt_applied is null)
      and (receipt_no is null) = (receipt_balance_after is null));
  end if;
  if not exists (select from pg_constraint where conname = 'fee_payment_receipt_money_in') then
    alter table fee_payment add constraint fee_payment_receipt_money_in check (
      receipt_no is null or (amount > 0 and receipt_seq > 0 and receipt_fy ~ '^[0-9]{2}-[0-9]{2}$'
                             and jsonb_typeof(receipt_applied) = 'array'));
  end if;
end $$;
create unique index if not exists fee_payment_receipt_seq on fee_payment (tenant_id, receipt_fy, receipt_seq)
  where receipt_no is not null;
create unique index if not exists fee_payment_receipt_no on fee_payment (tenant_id, receipt_no)
  where receipt_no is not null;

-- ------------------------------------------------------------------ the amount in words

-- Indian grouping: crore, lakh, thousand, hundred. Whole rupees and paise. 74500 -> 'Rupees seventy-four thousand
-- five hundred only'; 1.5 -> 'Rupees one and fifty paise only'.
create or replace function internal.words_below_100(p_n int) returns text
language sql immutable set search_path = pg_temp as $$
  select case when p_n = 0 then ''
              when p_n < 20 then (array['one','two','three','four','five','six','seven','eight','nine','ten','eleven',
                                        'twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen',
                                        'nineteen'])[p_n]
              else (array['twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'])[p_n / 10 - 1]
                   || case when p_n % 10 > 0 then '-' || (array['one','two','three','four','five','six','seven','eight',
                                                               'nine'])[p_n % 10] else '' end end
$$;

create or replace function internal.rupees_in_words(p_amount numeric) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  n bigint := floor(abs(p_amount));
  paise int := round((abs(p_amount) - floor(abs(p_amount))) * 100);
  crore bigint := n / 10000000;
  parts text[] := '{}';
begin
  if crore >= 100 then
    parts := parts || (regexp_replace(internal.rupees_in_words(crore), '^Rupees (.*) only$', '\1') || ' crore');
  elsif crore > 0 then
    parts := parts || (internal.words_below_100(crore::int) || ' crore');
  end if;
  n := n % 10000000;
  if n / 100000 > 0 then parts := parts || (internal.words_below_100((n / 100000)::int) || ' lakh'); end if;
  n := n % 100000;
  if n / 1000 > 0 then parts := parts || (internal.words_below_100((n / 1000)::int) || ' thousand'); end if;
  n := n % 1000;
  if n / 100 > 0 then parts := parts || (internal.words_below_100((n / 100)::int) || ' hundred'); end if;
  if n % 100 > 0 then parts := parts || internal.words_below_100((n % 100)::int); end if;
  if cardinality(parts) = 0 then parts := array['zero']; end if;
  return 'Rupees ' || array_to_string(parts, ' ')
         || case when paise > 0 then ' and ' || internal.words_below_100(paise) || ' paise' else '' end || ' only';
end $$;

-- '26-27' for any day from 1 April 2026 to 31 March 2027.
create or replace function internal.financial_year(p_on date) returns text
language sql immutable set search_path = pg_temp as $$
  select to_char(y % 100, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
  from (select extract(year from p_on)::int - case when extract(month from p_on) < 4 then 1 else 0 end as y) s
$$;

-- What a payment of p_amount by p_family pays, oldest charge first, given what was paid before it. Charges are the
-- family's positive fee_charge rows by due date (then when raised); a benefit or a reversal (a negative charge) counts
-- as credit already given, like a payment before this one. Whatever passes the last charge is an advance.
create or replace function internal.receipt_applied(p_family uuid, p_amount numeric, p_paid_before numeric)
returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with credit as (
    select greatest(p_paid_before + coalesce((select -sum(c.amount) from fee_charge c
                                               where c.family_id = p_family and c.amount < 0), 0), 0) as lo
  ), owed as (
    select c.id, c.child_id, c.label, c.due_on, c.amount,
           sum(c.amount) over (order by c.due_on, c.created_at, c.id) - c.amount as starts,
           sum(c.amount) over (order by c.due_on, c.created_at, c.id) as ends
    from fee_charge c where c.family_id = p_family and c.amount > 0
  ), slices as (
    select o.id, o.child_id, o.label, o.due_on, o.starts,
           (least(o.ends, credit.lo + p_amount) - greatest(o.starts, credit.lo))::numeric(12, 2) as amount
    from owed o, credit
  ), paid as (
    select s.* from slices s where s.amount > 0
  ), advance as (
    select (p_amount - coalesce((select sum(amount) from paid), 0))::numeric(12, 2) as amount
  )
  select coalesce(jsonb_agg(x0.x order by x0.ord, x0.starts), '[]'::jsonb) from (
    select 0 as ord, p.starts, jsonb_build_object('charge_id', p.id, 'child_id', p.child_id, 'label', p.label,
                                                 'due_on', p.due_on, 'amount', p.amount) as x
    from paid p
    union all
    select 1, 0, jsonb_build_object('label', 'Advance', 'amount', a.amount) from advance a where a.amount > 0
  ) x0 (ord, starts, x)
$$;

-- BEFORE INSERT on fee_payment: when receipts are on and this is money in, number it and fill the receipt columns.
create or replace function internal.fee_payment_receipt() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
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
  if new.amount <= 0 then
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
  new.receipt_applied := internal.receipt_applied(new.family_id, new.amount, before);
  new.receipt_balance_after := ((select coalesce(sum(c.amount), 0) from fee_charge c where c.family_id = new.family_id)
                                - before - new.amount)::numeric(12, 2);
  return new;
end $$;
drop trigger if exists fee_payment_receipt on fee_payment;
create trigger fee_payment_receipt before insert on fee_payment
  for each row execute function internal.fee_payment_receipt();

-- ------------------------------------------------------------------ a receipt and whether it stands

-- One row per receipt. status: 'issued'; 'cheque_waiting' (a cheque with no cleared or bounced event yet);
-- 'cancelled' (reversed by a later payment row, or the cheque bounced), with why and on which day.
create or replace view fee_receipt with (security_invoker = true) as
select p.tenant_id, p.id as payment_id, p.family_id, p.receipt_no, p.receipt_fy, p.receipt_seq, p.amount,
       p.receipt_words, p.paid_on, p.route, p.reference, p.bank, p.receipt_applied, p.receipt_balance_after,
       p.recorded_by, p.created_at as issued_at,
       case when r.id is not null or e.event = 'bounced' then 'cancelled'
            when p.route = 'cheque' and e.event is null then 'cheque_waiting'
            else 'issued' end as status,
       case when e.event = 'bounced' then 'bounced' when r.id is not null then 'reversed' end as cancelled_why,
       case when e.event = 'bounced' then e.on_date when r.id is not null then r.paid_on end as cancelled_on
from fee_payment p
left join fee_payment r on r.reverses = p.id
left join fee_cheque_event e on e.payment_id = p.id
where p.receipt_no is not null;

-- The parent's door: their own family's receipts, newest first; or one by its number (none when it is not theirs,
-- the same as a number that does not exist).
create or replace function pii.parent_receipts(p_parent uuid, p_receipt_no text default null)
returns table (receipt_no text, amount numeric, receipt_words text, paid_on date, route text, reference text,
               receipt_applied jsonb, receipt_balance_after numeric, status text, cancelled_why text,
               cancelled_on date, issued_at timestamptz)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select r.receipt_no, r.amount, r.receipt_words, r.paid_on, r.route, r.reference, r.receipt_applied,
         r.receipt_balance_after, r.status, r.cancelled_why, r.cancelled_on, r.issued_at
  from public.parent pa join public.fee_receipt r on r.family_id = pa.family_id
  where pa.id = p_parent and (p_receipt_no is null or r.receipt_no = p_receipt_no)
  order by r.issued_at desc, r.receipt_seq desc
$$;
revoke all on function pii.parent_receipts(uuid, text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on fee_receipt to app_web;
    grant execute on function pii.parent_receipts(uuid, text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on fee_receipt to app_engine;
    grant execute on function pii.parent_receipts(uuid, text) to app_engine;
  end if;
end $$;
