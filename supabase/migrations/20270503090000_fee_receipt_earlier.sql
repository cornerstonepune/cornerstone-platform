-- Receipts for the payments made before receipts began, and receipts sent by email and WhatsApp (ADR 0251).
--
-- Receipts were switched on for payments dated from 9 Dec 2026 (ADR 0165). Everything paid before that has none: the
-- 2026-27 money brought forward from the office's sheet (ADR 0177, route 'brought_forward', one payment per family,
-- no date or reference) and the transfers the office recorded on 9 Dec for days before it.
--
-- * fee_payment is append-only, so a receipt made after the fact cannot be six more columns on it: it is a row of
--   `fee_receipt_earlier`, one per payment, never changed. Its own series, `<prefix>/<fy>/E<seq>` (CS/26-27/E0001), so
--   the main book keeps only payments numbered the day they were recorded. One receipt per payment, listing what it
--   paid; a brought-forward payment lists exactly the paid lines the same load wrote (same created_at, ADR 0177 note),
--   and says it comes from the school's records (`basis` 'school_records'): no date, mode or reference is invented.
-- * `internal.fee_receipts_earlier(tenant, actor)` issues them in date order; `internal.fee_receipts_earlier_dry(tenant)`
--   lists what it would issue. A payment
--   whose lines do not add up is listed with why and skipped; it never stops the rest. A second run adds only new ones.
-- * The view `fee_receipt` now reads both books; two columns at its end: `basis` and `known_by` (the day the school's
--   records held a brought-forward payment, so its receipt says "on or before").
-- * internal.receipt_applied: a reversed charge and its reversal are left out together (they were counted as a credit
--   while the reversed charge stayed owed, so a payment from a family whose fee was corrected was listed against later
--   lines). Each line now carries its fee year.
-- * `fee_receipt_send`: one row per receipt, parent and way: 'whatsapp' when the office opened the chat (wa.me; nothing
--   is sent by the site), 'email' queued, then sent or failed by the engine with the receipt as a PDF.
--
-- ADDITIVE ONLY: two tables, one view replaced (columns added at its end); internal.receipt_applied and
-- pii.parent_statement replaced, pii.parent_receipts made again with two more columns, two functions added.

-- ------------------------------------------------------------------ what a payment paid, with corrections left out

create or replace function internal.receipt_applied(p_family uuid, p_amount numeric, p_paid_before numeric)
returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with live as (  -- a charge and its reversal both leave: together they add to nothing
    select c.* from fee_charge c
    where c.family_id = p_family and c.reverses is null
      and not exists (select 1 from fee_charge r where r.reverses = c.id)
  ), credit as (
    select greatest(p_paid_before + coalesce((select -sum(l.amount) from live l where l.amount < 0), 0), 0) as lo
  ), owed as (
    select l.id, l.child_id, l.label, l.due_on, l.plan_id,
           sum(l.amount) over (order by l.due_on, l.created_at, l.id) - l.amount as starts,
           sum(l.amount) over (order by l.due_on, l.created_at, l.id) as ends
    from live l where l.amount > 0
  ), slices as (
    select o.id, o.child_id, o.label, o.due_on, o.plan_id, o.starts,
           (least(o.ends, credit.lo + p_amount) - greatest(o.starts, credit.lo))::numeric(12, 2) as amount
    from owed o, credit
  ), paid as (
    select s.* from slices s where s.amount > 0
  ), advance as (
    select (p_amount - coalesce((select sum(amount) from paid), 0))::numeric(12, 2) as amount
  )
  select coalesce(jsonb_agg(x0.x order by x0.ord, x0.starts), '[]'::jsonb) from (
    select 0 as ord, p.starts, jsonb_build_object('charge_id', p.id, 'child_id', p.child_id, 'label', p.label,
                                                 'due_on', p.due_on, 'amount', p.amount,
                                                 'year', (select fp.year_label from fee_plan fp where fp.id = p.plan_id)) as x
    from paid p
    union all
    select 1, 0, jsonb_build_object('label', 'Advance', 'amount', a.amount) from advance a where a.amount > 0
  ) x0 (ord, starts, x)
$$;

-- ------------------------------------------------------------------ the earlier book

create table if not exists fee_receipt_earlier (
  payment_id     uuid primary key references fee_payment(id),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  receipt_fy     text not null check (receipt_fy ~ '^[0-9]{2}-[0-9]{2}$'),
  receipt_seq    integer not null check (receipt_seq > 0),
  receipt_no     text not null,
  receipt_words  text not null,
  receipt_applied jsonb not null check (jsonb_typeof(receipt_applied) = 'array'),
  basis          text check (basis in ('school_records')),  -- null: the payment's own date and reference stand
  known_by       date,                                       -- for school_records: paid on or before this day
  issued_by      text not null check (btrim(issued_by) <> ''),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, receipt_fy, receipt_seq),
  unique (tenant_id, receipt_no),
  check ((basis is null) = (known_by is null))
);

drop trigger if exists fee_receipt_earlier_append_only on fee_receipt_earlier;
create trigger fee_receipt_earlier_append_only before update or delete on fee_receipt_earlier
  for each statement execute function internal.forbid_change();

-- Issues a receipt for each payment that should have one and has none, oldest first; returns each with its number (or
-- why not, then it is skipped). Receipts must be switched on (config fees.receipts); money in only; a reversed payment, a bounced
-- cheque and a payment already numbered either way are left out.
create or replace function internal.fee_receipts_earlier(p_tenant uuid, p_actor text)
returns table (payment_id uuid, family_id uuid, receipt_no text, amount numeric, paid_on date, route text,
               basis text, problem text)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  s jsonb;
  r record;
  fy text;
  nxt integer;
  lines jsonb;
  prefix text;
  before numeric;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'earlier receipts name who issued them';
  end if;
  select c.value into s from config c where c.tenant_id = p_tenant and c.key = 'fees.receipts';
  if s is null then
    raise exception 'receipts are switched off (config fees.receipts)';
  end if;
  prefix := coalesce(nullif(btrim(s ->> 'prefix'), ''), 'R');
  perform pg_advisory_xact_lock(hashtextextended('fee_receipt_earlier:' || p_tenant, 0));
  for r in
    select p.* from fee_payment p
    where p.tenant_id = p_tenant and p.amount > 0 and p.receipt_no is null
      and not exists (select 1 from fee_receipt_earlier e where e.payment_id = p.id)
      and not exists (select 1 from fee_payment x where x.reverses = p.id)
      and not exists (select 1 from fee_cheque_event ev where ev.payment_id = p.id and ev.event = 'bounced')
    order by (p.route = 'brought_forward') desc, p.paid_on, p.created_at, p.id
  loop
    fy := internal.financial_year(case when r.route = 'brought_forward' then r.created_at::date else r.paid_on end);
    if r.route = 'brought_forward' then
      -- exactly the paid lines the same load wrote (ADR 0177 item 1)
      select coalesce(jsonb_agg(jsonb_build_object('charge_id', c.id, 'child_id', c.child_id, 'label', c.label,
                                                   'due_on', c.due_on, 'amount', c.amount, 'year', fp.year_label)
                                order by c.child_id, c.due_on, c.created_at, c.id), '[]'::jsonb)
      into lines
      from fee_charge c left join fee_plan fp on fp.id = c.plan_id
      where c.family_id = r.family_id and c.created_at = r.created_at and c.amount > 0
        and c.note like '%fee tracker, paid, sheet row%';
      if (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(lines) x) <> r.amount then
        payment_id := r.id; family_id := r.family_id; receipt_no := null; amount := r.amount; paid_on := null;
        route := r.route; basis := 'school_records'; problem := 'its paid lines do not add up to the amount';
        return next;
        continue;
      end if;
    else
      -- what the family paid before it, a reversed payment and its reversal left out together
      select coalesce(sum(p.amount), 0) into before from fee_payment p
      where p.family_id = r.family_id and (p.paid_on, p.created_at, p.id) < (r.paid_on, r.created_at, r.id)
        and p.reverses is null and not exists (select 1 from fee_payment x where x.reverses = p.id);
      lines := internal.receipt_applied(r.family_id, r.amount, before);
    end if;
    select coalesce(max(e.receipt_seq), 0) + 1 into nxt
    from fee_receipt_earlier e where e.tenant_id = p_tenant and e.receipt_fy = fy;
    payment_id := r.id; family_id := r.family_id; amount := r.amount; route := r.route; problem := null;
    receipt_no := prefix || '/' || fy || '/E' || to_char(nxt, 'FM0000');
    basis := case when r.route = 'brought_forward' then 'school_records' end;
    paid_on := case when r.route = 'brought_forward' then null else r.paid_on end;
    insert into fee_receipt_earlier (payment_id, tenant_id, receipt_fy, receipt_seq, receipt_no, receipt_words,
                                       receipt_applied, basis, known_by, issued_by)
      values (r.id, p_tenant, fy, nxt, receipt_no, internal.rupees_in_words(r.amount), lines, basis,
              case when basis is not null then r.created_at::date end, btrim(p_actor));
    return next;
  end loop;
end $$;

-- The same list, written nowhere: what fee_receipts_earlier would issue now (its dry run).
create or replace function internal.fee_receipts_earlier_dry(p_tenant uuid)
returns table (payment_id uuid, family_id uuid, receipt_no text, amount numeric, paid_on date, route text,
               basis text, problem text)
language sql stable security definer set search_path = public, pg_temp as $$
  with s as (select c.value from config c where c.tenant_id = p_tenant and c.key = 'fees.receipts'),
  todo as (
    select p.*, internal.financial_year(case when p.route = 'brought_forward' then p.created_at::date else p.paid_on end) as fy,
           case when p.route = 'brought_forward' and p.amount <> (
             select coalesce(sum(c.amount), 0) from fee_charge c
             where c.family_id = p.family_id and c.created_at = p.created_at and c.amount > 0
               and c.note like '%fee tracker, paid, sheet row%') then 'its paid lines do not add up to the amount' end as problem
    from fee_payment p
    where p.tenant_id = p_tenant and p.amount > 0 and p.receipt_no is null and exists (select 1 from s)
      and not exists (select 1 from fee_receipt_earlier e where e.payment_id = p.id)
      and not exists (select 1 from fee_payment x where x.reverses = p.id)
      and not exists (select 1 from fee_cheque_event ev where ev.payment_id = p.id and ev.event = 'bounced')
  ), numbered as (
    select t.*, (select coalesce(max(e.receipt_seq), 0) from fee_receipt_earlier e
                 where e.tenant_id = p_tenant and e.receipt_fy = t.fy)
                + row_number() over (partition by t.fy, t.problem is null
                                     order by (t.route = 'brought_forward') desc, t.paid_on, t.created_at, t.id) as nxt
    from todo t
  )
  select n.id, n.family_id,
         case when n.problem is null then coalesce(nullif(btrim((select value ->> 'prefix' from s)), ''), 'R')
                                          || '/' || n.fy || '/E' || to_char(n.nxt, 'FM0000') end,
         n.amount, case when n.route = 'brought_forward' then null else n.paid_on end, n.route,
         case when n.route = 'brought_forward' then 'school_records' end, n.problem
  from numbered n
  order by (n.route = 'brought_forward') desc, n.paid_on, n.created_at, n.id
$$;

-- ------------------------------------------------------------------ both books as one view

create or replace view fee_receipt with (security_invoker = true) as
select p.tenant_id, p.id as payment_id, p.family_id, p.receipt_no, p.receipt_fy, p.receipt_seq, p.amount,
       p.receipt_words, p.paid_on, p.route, p.reference, p.bank, p.receipt_applied, p.receipt_balance_after,
       p.recorded_by, p.created_at as issued_at,
       case when r.id is not null or e.event = 'bounced' then 'cancelled'
            when p.route = 'cheque' and e.event is null then 'cheque_waiting'
            else 'issued' end as status,
       case when e.event = 'bounced' then 'bounced' when r.id is not null then 'reversed' end as cancelled_why,
       case when e.event = 'bounced' then e.on_date when r.id is not null then r.paid_on end as cancelled_on,
       null::text as basis, null::date as known_by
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
       x.basis, x.known_by
from fee_receipt_earlier x
join fee_payment p on p.id = x.payment_id
left join fee_payment r on r.reverses = p.id
left join fee_cheque_event e on e.payment_id = p.id;

-- The parent's door reads the earlier book too, and says how a receipt was made (its return type grows, so it is made
-- again). Same rows as before for every receipt that already existed.
drop function if exists pii.parent_receipts(uuid, text);
create function pii.parent_receipts(p_parent uuid, p_receipt_no text default null)
returns table (receipt_no text, amount numeric, receipt_words text, paid_on date, route text, reference text,
               receipt_applied jsonb, receipt_balance_after numeric, status text, cancelled_why text,
               cancelled_on date, issued_at timestamptz, basis text, known_by date)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select r.receipt_no, r.amount, r.receipt_words, r.paid_on, r.route, r.reference, r.receipt_applied,
         r.receipt_balance_after, r.status, r.cancelled_why, r.cancelled_on, r.issued_at, r.basis, r.known_by
  from public.parent pa join public.fee_receipt r on r.family_id = pa.family_id
  where pa.id = p_parent and (p_receipt_no is null or r.receipt_no = p_receipt_no)
  order by r.issued_at desc, r.receipt_seq desc
$$;
revoke all on function pii.parent_receipts(uuid, text) from public;

-- ------------------------------------------------------------------ sent to parents

create table if not exists fee_receipt_send (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  payment_id  uuid not null references fee_payment(id),
  parent_id   uuid not null references parent(id) on delete cascade,
  channel     text not null check (channel in ('whatsapp', 'email')),
  state       text not null check (state in ('opened', 'queued', 'sent', 'failed')),
  error       text,
  asked_by    text not null check (btrim(asked_by) <> ''),
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((channel = 'whatsapp') = (state = 'opened')),
  check ((state = 'sent') = (sent_at is not null))
);
create index if not exists fee_receipt_send_payment_idx on fee_receipt_send (payment_id);
create index if not exists fee_receipt_send_queued_idx on fee_receipt_send (created_at) where state = 'queued';
-- one email a parent a receipt waiting or gone: a second press does not send it twice (a failed one may be asked again)
create unique index if not exists fee_receipt_send_one_email on fee_receipt_send (payment_id, parent_id)
  where channel = 'email' and state in ('queued', 'sent');

insert into config (tenant_id, key, value, description)
select t.id, 'fees.receipt_email', '{"on": false}'::jsonb,
       'Receipts by email to parents (ADR 0251): while "on" is false the engine sends none (a test to staff still goes).'
from tenant t
on conflict (tenant_id, key) do nothing;

-- ------------------------------------------------------------------ the parent's statement names either receipt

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
    select p.id, p.paid_on, 'payment', null, null, null, p.route,
           coalesce(p.receipt_no, (select x.receipt_no from public.fee_receipt_earlier x where x.payment_id = p.id)),
           0, p.amount, p.created_at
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

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.fee_receipts_earlier(uuid, text), internal.fee_receipts_earlier_dry(uuid)
  from public;
alter table fee_receipt_earlier enable row level security;
alter table fee_receipt_send enable row level security;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on fee_receipt, fee_receipt_earlier to app_web;
    grant execute on function pii.parent_receipts(uuid, text) to app_web;
    grant select, insert on fee_receipt_send to app_web;
    drop policy if exists fee_receipt_earlier_web on fee_receipt_earlier;
    create policy fee_receipt_earlier_web on fee_receipt_earlier for select to app_web using (true);
    drop policy if exists fee_receipt_send_web on fee_receipt_send;
    create policy fee_receipt_send_web on fee_receipt_send for all to app_web using (true) with check (state in ('opened', 'queued'));
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on fee_receipt, fee_receipt_earlier to app_engine;
    grant execute on function pii.parent_receipts(uuid, text) to app_engine;
    grant select, update on fee_receipt_send to app_engine;
    grant execute on function internal.fee_receipts_earlier(uuid, text), internal.fee_receipts_earlier_dry(uuid)
      to app_engine;
    drop policy if exists fee_receipt_earlier_engine on fee_receipt_earlier;
    create policy fee_receipt_earlier_engine on fee_receipt_earlier for all to app_engine using (true) with check (true);
    drop policy if exists fee_receipt_send_engine on fee_receipt_send;
    create policy fee_receipt_send_engine on fee_receipt_send for all to app_engine using (true) with check (true);
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'fee_receipt_earlier', null, null, null, 'school_wide',
   'a receipt issued after the fact for a payment made before receipts began: its number, words and lines; no name. Written only by internal.fee_receipts_earlier, never changed'),
  ('public', 'fee_receipt_send', null, null, null, 'school_wide',
   'one row per receipt, parent and way (email or WhatsApp): payment id, parent id, state, a short error, who asked; no name, no address (the engine reads the address from pii.parent at send time)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
