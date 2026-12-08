-- A payment brought forward from the office's sheet (ADR 0177): route 'brought_forward'.
--
-- The 2026-27 Fee Tracker says, by font colour, which of a child's lines are paid, but not when, how or with what
-- reference. `engine fees carry-paid` enters each paid line as a charge and what was paid as one `fee_payment` per
-- family with route 'brought_forward'. It is not a bank movement: the bank tally never proposes it (tally reads transfer and
-- cheque only), the forms never offer it, and the database never issues a receipt for it (below).
--
-- ADDITIVE ONLY: one check widened, the receipt trigger function replaced with one more early return.

alter table fee_payment drop constraint if exists fee_payment_route_check;
alter table fee_payment add constraint fee_payment_route_check
  check (route in ('transfer', 'cheque', 'cash', 'brought_forward'));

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
  new.receipt_applied := internal.receipt_applied(new.family_id, new.amount, before);
  new.receipt_balance_after := ((select coalesce(sum(c.amount), 0) from fee_charge c where c.family_id = new.family_id)
                                - before - new.amount)::numeric(12, 2);
  return new;
end $$;
