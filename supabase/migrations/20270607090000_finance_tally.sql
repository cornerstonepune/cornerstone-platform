-- One Tally file per legal entity (ADR 0286), step 6 of Nimish's finance plan (22 Dec 2026: "ensure the right files are generated", "map income,
-- expenses etc. to the right entities"). Every fee, receipt, bill, claim and closed payslip read as balanced debits and credits. A founder closes a
-- month for an entity: its file is kept as it is, and whatever changes later comes in the next file as a correction. Nothing is sent anywhere.
-- Nothing can be closed before May 2027: the books start on 1 April 2027 (books_from).

alter table pii.legal_entity add column if not exists takes_fees boolean not null default false;
alter table pii.legal_entity add column if not exists books_from date not null default '2027-04-01';
alter table pii.legal_entity add column if not exists tally_names jsonb not null default '{}';
create unique index if not exists legal_entity_takes_fees on pii.legal_entity (tenant_id) where takes_fees;
comment on column pii.legal_entity.takes_fees is 'Parents'' fees land in this entity''s bank account, whichever entity earns them.';
comment on column pii.legal_entity.tally_names is 'The accountant''s own ledger names: {"our name": "theirs"}.';

create table if not exists pii.finance_file (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id),
  entity_id uuid not null references pii.legal_entity (id),
  month date not null check (month = date_trunc('month', month)::date),
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  closed_by uuid not null references staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, month)
);
comment on table pii.finance_file is 'A month of one entity''s books as given to Tally: [{key, dated, ledger, grp, business, amount (+ debit, - credit), about}]. Never changed.';
drop trigger if exists finance_file_kept on pii.finance_file;
create trigger finance_file_kept before update or delete on pii.finance_file for each row execute function internal.forbid_change();

-- An entity's name is a ledger in the other's Tally: once a month is closed it stays.
create or replace function internal.finance_entity_named() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select from pii.finance_file where tenant_id = old.tenant_id) then raise exception 'its name is already in a closed Tally file, so it stays'; end if;
  return new;
end $$;
drop trigger if exists finance_entity_named on pii.legal_entity;
create trigger finance_entity_named before update on pii.legal_entity for each row when (old.name is distinct from new.name) execute function internal.finance_entity_named();

-- What of a typed bank reference goes into a file: its number, never the words beside it, which may be somebody's name.
create or replace function internal.finance_ref(p_ref text) returns text
language sql immutable set search_path = public, pg_temp as $$ select coalesce(', ' || substring(p_ref from '[A-Za-z]{0,6}[0-9][A-Za-z0-9]*'), '') $$;

-- What an entity's books say from one month to another, worked out from the console's own rows: + is a debit, - a credit, and every key adds to zero.
-- Money moves on the day it moved; income and cost in the month the profit and loss has them. `key` names the thing behind the lines, so a later
-- reading of the same thing can be set against what was already given. No parent, child or member of staff is named in it.
create or replace function internal.finance_book(p_entity uuid, p_from date, p_to date)
returns table (key text, dated date, ledger text, grp text, business text, amount numeric, about text)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (
    select e.*, (select r.id from pii.legal_entity r where r.tenant_id = e.tenant_id and r.takes_fees) as bank_of,
           (p_to + interval '1 month' - interval '1 day')::date as upto
    from pii.legal_entity e where e.id = p_entity
  ), tag as (
    select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t join me on t.tenant_id = me.tenant_id order by t.charge_id, t.expense_id, t.seq desc
  ), month as (
    select m::date as m, (m + interval '1 month' - interval '1 day')::date as last from generate_series(p_from, p_to, interval '1 month') m
  ), fee as (
    select m.m, m.last, l.* from month m
    cross join lateral jsonb_to_recordset(public.finance_pnl_get(m.m, m.m, p_entity)) l(side text, what text, business text, amount numeric) where l.side = 'income'
  ), got as (
    -- money from parents: a payment's split on a day, by the entity that earned it (money for no charge yet is held by the entity it was paid to)
    select s.payment_id, s.on_date, case when p.route = 'cash' then 'Cash' else 'School bank account' end as into_ledger, p.receipt_no, p.reverses is not null as back,
           coalesce(t.entity_id, me.bank_of) as entity, sum(s.amount) as amount
    from pii.finance_split s join me on s.tenant_id = me.tenant_id join fee_payment p on p.id = s.payment_id left join tag t on t.charge_id = s.charge_id
    where p.route <> 'brought_forward' and s.on_date between p_from and me.upto group by 1, 2, 3, 4, 5, 6 having sum(s.amount) <> 0
  ), claim as (
    select e.id, e.category, e.spent_on, e.paid_on, e.payment_mode, e.payment_ref, e.amount, t.business, t.entity_id,
           (select q.entity_id from pii.payslip q where e.id = any (q.claim_ids)) as payer
    from expense e join tag t on t.expense_id = e.id where internal.finance_claim_stands(e)
  ), slip as (
    select q.*, (q.month + interval '1 month' - interval '1 day')::date as last from pii.payslip q where q.entity_id = p_entity and q.closed_at is not null
  ), line as (
    -- a month's fees: what the profit and loss calls earned
    select 'fees:' || to_char(f.m, 'YYYY-MM') as key, f.last as dated, f.what as ledger, 'Direct Incomes' as grp, f.business, -f.amount as amount, 'Fees earned in ' || to_char(f.m, 'FMMonth YYYY') as about
    from fee f where f.what not like 'GST in %'
    union all
    select 'fees:' || to_char(f.m, 'YYYY-MM'), f.last, 'Fees from parents', 'Sundry Debtors', null, sum(f.amount), 'Fees earned in ' || to_char(f.m, 'FMMonth YYYY')
    from fee f where f.what not like 'GST in %' group by f.m, f.last
    union all
    select 'gst:' || to_char(i.for_month, 'YYYY-MM'), m.last, k.ledger, k.grp, case k.n when 1 then i.business end,
           sum(case i.kind when 'invoice' then 1 else -1 end * case k.n when 1 then i.cgst + i.sgst when 2 then -i.cgst else -i.sgst end), 'GST inside the fees of ' || to_char(i.for_month, 'FMMonth YYYY')
    from pii.finance_invoice i join month m on m.m = i.for_month
    cross join (values (1, 'GST inside fees', 'Direct Incomes'), (2, 'Output CGST', 'Duties & Taxes'), (3, 'Output SGST', 'Duties & Taxes')) k(n, ledger, grp)
    where i.entity_id = p_entity group by i.for_month, m.last, k.n, k.ledger, k.grp, case k.n when 1 then i.business end
    union all
    -- money in, once a founder has said whose bank it reaches: that entity owes the other its share
    select 'receipt:' || g.payment_id || ':' || g.on_date, g.on_date, k.ledger, k.grp, null, k.amount,
           case when g.back then 'Money given back or a payment corrected' else 'Fees received' end || coalesce(', receipt ' || g.receipt_no, '')
    from got g cross join me join pii.legal_entity bank on bank.id = me.bank_of join pii.legal_entity earns on earns.id = g.entity
    cross join lateral (
      select case when me.id = me.bank_of then g.into_ledger else 'Current account: ' || bank.name end, case when me.id <> me.bank_of then 'Loans & Advances (Asset)' when g.into_ledger = 'Cash' then 'Cash-in-Hand' else 'Bank Accounts' end, g.amount
      union all
      select case when g.entity = me.id then 'Fees from parents' else 'Current account: ' || earns.name end, case when g.entity = me.id then 'Sundry Debtors' else 'Loans & Advances (Asset)' end, -g.amount
    ) k(ledger, grp, amount)
    where me.id in (me.bank_of, g.entity)
    union all
    -- bills, in the month they are for; then paid, less the tax kept back
    select 'bill:' || b.id, case when date_trunc('month', b.billed_on) = b.for_month then b.billed_on else m.last end, k.ledger, k.grp, case k.n when 1 then b.business end, k.amount, 'Bill' || coalesce(' ' || b.bill_no, '') || ' of ' || to_char(b.billed_on, 'FMDD Mon YYYY')
    from pii.finance_bill b join month m on m.m = b.for_month
    cross join lateral (values (1, b.kind, 'Indirect Expenses', b.amount), (2, btrim(b.vendor), 'Sundry Creditors', -b.amount)) k(n, ledger, grp, amount)
    where b.entity_id = p_entity and b.cancelled_at is null
    union all
    select 'bill-paid:' || b.id, b.paid_on, k.ledger, k.grp, null, k.amount, 'Bill' || coalesce(' ' || b.bill_no, '') || ' paid' || internal.finance_ref(b.paid_ref)
    from pii.finance_bill b cross join me
    cross join lateral (values (btrim(b.vendor), 'Sundry Creditors', b.amount), (case when b.paid_ref ilike '%cash%' then 'Cash' else 'School bank account' end, case when b.paid_ref ilike '%cash%' then 'Cash-in-Hand' else 'Bank Accounts' end, b.tds_amount - b.amount), ('TDS to pay', 'Duties & Taxes', -b.tds_amount)) k(ledger, grp, amount)
    where b.entity_id = p_entity and b.cancelled_at is null and b.paid_on between p_from and me.upto
    union all
    -- staff claims, on the day the money was spent; then paid, by the entity that paid them
    select 'claim:' || c.id, c.spent_on, k.ledger, k.grp, case k.n when 1 then c.business end, k.amount, 'Staff claim'
    from claim c cross join me
    cross join lateral (values (1, 'Claims: ' || c.category, 'Indirect Expenses', c.amount), (2, 'Staff claims to pay', 'Current Liabilities', -c.amount)) k(n, ledger, grp, amount)
    where c.entity_id = me.id and c.spent_on between p_from and me.upto
    union all
    select 'claim-paid:' || c.id, c.paid_on, k.ledger, k.grp, null, k.amount, 'Staff claim paid' || internal.finance_ref(c.payment_ref)
    from claim c cross join me join pii.legal_entity bears on bears.id = c.entity_id join pii.legal_entity pays on pays.id = coalesce(c.payer, c.entity_id)
    cross join lateral (
      select case when bears.id = me.id then 'Staff claims to pay' else 'Current account: ' || bears.name end, case when bears.id = me.id then 'Current Liabilities' else 'Loans & Advances (Asset)' end, c.amount
      union all
      select case when pays.id <> me.id then 'Current account: ' || pays.name when c.payment_mode ilike 'cash' then 'Cash' else 'School bank account' end,
             case when pays.id <> me.id then 'Loans & Advances (Asset)' when c.payment_mode ilike 'cash' then 'Cash-in-Hand' else 'Bank Accounts' end, -c.amount
    ) k(ledger, grp, amount)
    where me.id in (bears.id, pays.id) and c.paid_on between p_from and me.upto
    union all
    -- a month's closed pay as one entry; then paid, one entry a bank reference
    select 'pay:' || to_char(q.month, 'YYYY-MM'), q.last, k.ledger, k.grp, case when k.cost then q.business end, sum(k.amount), 'Pay of ' || to_char(q.month, 'FMMonth YYYY')
    from slip q join month m on m.m = q.month
    cross join lateral (values ('Salaries', 'Indirect Expenses', true, q.pay), ('Employer''s share of PF, ESI and LWF', 'Indirect Expenses', true, q.employer),
      ('PF to pay', 'Current Liabilities', false, -q.pf - q.employer_pf), ('ESI to pay', 'Current Liabilities', false, -q.esi - q.employer_esi), ('Professional tax to pay', 'Current Liabilities', false, -q.pt),
      ('LWF to pay', 'Current Liabilities', false, -q.lwf - q.employer_lwf), ('TDS to pay', 'Duties & Taxes', false, -q.tds), ('Salaries to pay', 'Current Liabilities', false, q.kept - q.pay)) k(ledger, grp, cost, amount)
    group by q.month, q.last, k.ledger, k.grp, case when k.cost then q.business end
    union all
    select 'pay-paid:' || q.paid_on || ':' || md5(q.paid_ref), q.paid_on, k.ledger, k.grp, null, sum(k.amount), 'Salaries paid' || internal.finance_ref(q.paid_ref)
    from slip q cross join me cross join lateral (values ('Salaries to pay', 'Current Liabilities', q.pay - q.kept), ('School bank account', 'Bank Accounts', q.kept - q.pay)) k(ledger, grp, amount)
    where q.paid_on between p_from and me.upto group by q.paid_on, q.paid_ref, k.ledger, k.grp
  )
  select l.key, l.dated, l.ledger, l.grp, l.business, sum(l.amount), l.about from line l group by l.key, l.dated, l.ledger, l.grp, l.business, l.about having sum(l.amount) <> 0
$$;

-- The lines of a month's file before it is closed. Next in turn to close: everything the books say up to then, less what earlier files gave, so
-- whatever changed since is in it, dated the first of the month. Any other month: that month alone, to look at.
create or replace function internal.finance_file_lines(p_entity uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_from date; v_next boolean;
begin
  select e.books_from, p_month = coalesce((select max(f.month) from pii.finance_file f where f.entity_id = e.id) + interval '1 month', e.books_from) into v_from, v_next
  from pii.legal_entity e where e.id = p_entity;
  return coalesce((
    with now_said as (
      select * from internal.finance_book(p_entity, case when v_next then v_from else p_month end, p_month)
    ), given as (
      select g.* from pii.finance_file f
      cross join lateral jsonb_to_recordset(f.lines) g(key text, dated date, ledger text, grp text, business text, amount numeric, about text) where v_next and f.entity_id = p_entity
    ), line as (
      select x.key, x.ledger, x.grp, x.business, sum(x.amount) as amount from (
        select n.key, n.ledger, n.grp, n.business, n.amount from now_said n union all select g.key, g.ledger, g.grp, g.business, -g.amount from given g) x
      group by 1, 2, 3, 4 having sum(x.amount) <> 0
    ), word as (
      -- a thing dated in this month and never given before keeps its own day; anything else is a correction
      select distinct on (l.key) l.key, coalesce(n.dated, g.dated) as day, coalesce(n.about, g.about) as about, g.key is not null or n.dated < p_month as late
      from line l left join now_said n on n.key = l.key left join given g on g.key = l.key order by l.key, n.dated desc, g.dated
    )
    select jsonb_agg(jsonb_build_object('key', l.key, 'dated', case when w.late then p_month else w.day end, 'ledger', l.ledger, 'grp', l.grp, 'business', l.business, 'amount', l.amount,
                                        'about', case when w.late then 'Correction, first dated ' || to_char(w.day, 'FMDD Mon YYYY') || ': ' else '' end || w.about)
                     order by case when w.late then p_month else w.day end, l.key, l.amount desc, l.ledger, l.business)
    from line l join word w on w.key = l.key), '[]');
end $$;

-- Why a month cannot be closed yet, for one entity: a word each, which the page says in full.
create or replace function internal.finance_file_waits(p_entity uuid, p_month date) returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select array_remove(array[
    case when p_month < e.books_from then 'early' end,
    case when p_month + interval '1 month' > coalesce(internal.school_day(e.tenant_id, now()), current_date) then 'running' end,
    case when p_month > e.books_from and p_month > coalesce((select max(f.month) from pii.finance_file f where f.entity_id = e.id) + interval '1 month', e.books_from) then 'order' end,
    case when not exists (select from pii.legal_entity r where r.tenant_id = e.tenant_id and r.takes_fees) then 'bank' end,
    case when p_month >= e.books_from and (exists (select from jsonb_to_recordset(public.finance_pnl_get(greatest(e.books_from, (p_month - interval '11 months')::date), p_month, null)) l(unsaid numeric) where l.unsaid <> 0)
           or exists (select from (select distinct on (t.expense_id) t.expense_id, t.entity_id from pii.finance_tag t where t.tenant_id = e.tenant_id and t.expense_id is not null order by t.expense_id, t.seq desc) t
                      join expense x on x.id = t.expense_id where t.entity_id is null and x.paid_on >= e.books_from and x.paid_on < p_month + interval '1 month')) then 'unsaid' end,
    case when exists (select from pii.payslip q where q.entity_id = e.id and q.month between e.books_from and p_month and q.closed_at is null)
           or exists (select from (select distinct on (s.staff_id) s.* from pii.salary s where s.tenant_id = e.tenant_id and s.from_month <= p_month order by s.staff_id, s.from_month desc, s.seq desc) s
                      where s.entity_id = e.id and s.monthly > 0 and not exists (select from pii.payslip q where q.staff_id = s.staff_id and q.month = p_month)) then 'pay' end], null)
  from pii.legal_entity e where e.id = p_entity
$$;

-- ------------------------------------------------------------------ the founders' doors

-- Each entity's file for a month: the kept one when it is closed, or what it would say now and what it waits for.
create or replace function public.finance_file_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_month date;
begin
  perform internal.finance_founder();
  v_today := coalesce(internal.school_day(v_tenant, now()), current_date);
  v_month := least(coalesce(date_trunc('month', p_month), date_trunc('month', v_today) - interval '1 month'), date_trunc('month', v_today))::date;
  return jsonb_build_object('month', to_char(v_month, 'YYYY-MM'), 'now', to_char(v_today, 'YYYY-MM'), 'entities', (
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'takes_fees', e.takes_fees, 'books_from', to_char(e.books_from, 'YYYY-MM'), 'names', e.tally_names,
      'closed', case when f.id is not null then jsonb_build_object('at', f.created_at, 'who', (select p.name from pii.staff p where p.staff_id = f.closed_by)) end,
      'waits', case when f.id is null then to_jsonb(internal.finance_file_waits(e.id, v_month)) else '[]' end,
      'lines', case when f.id is null then internal.finance_file_lines(e.id, v_month) else f.lines end) order by e.name), '[]')
    from pii.legal_entity e left join pii.finance_file f on f.entity_id = e.id and f.month = v_month where e.tenant_id = v_tenant));
end $$;

-- Closes a month for one entity. `p_count` and `p_total`: the lines and the debits the founder saw; if they are no longer that, nothing is closed.
create or replace function public.finance_file_close(p_entity uuid, p_month date, p_count integer, p_total numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_month date := date_trunc('month', p_month)::date; v_lines jsonb; v_waits text[];
begin
  if v_month is null or not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity and the month'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_file:' || v_tenant, 0));
  if exists (select from pii.finance_file where entity_id = p_entity and month = v_month) then raise exception 'that month is already closed'; end if;
  v_waits := internal.finance_file_waits(p_entity, v_month);
  if cardinality(v_waits) > 0 then raise exception 'this month cannot be closed yet: look at what it waits for'; end if;
  v_lines := internal.finance_file_lines(p_entity, v_month);
  if exists (select from jsonb_to_recordset(v_lines) l(key text, amount numeric) group by l.key having sum(l.amount) <> 0) then raise exception 'an entry does not balance: nothing was closed'; end if;
  if jsonb_array_length(v_lines) is distinct from p_count or (select coalesce(sum(l.amount) filter (where l.amount > 0), 0) from jsonb_to_recordset(v_lines) l(amount numeric)) is distinct from p_total then
    raise exception 'the figures have changed since you opened the page: look at them again before you close it';
  end if;
  insert into pii.finance_file (tenant_id, entity_id, month, lines, closed_by) values (v_tenant, p_entity, v_month, v_lines, v_me);
end $$;

-- Whose bank account the fees land in. Not changed once a month is closed: every file since would have to be corrected.
create or replace function public.finance_file_bank_set(p_entity uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant();
begin
  perform internal.finance_founder();
  if not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_file:' || v_tenant, 0));
  if exists (select from pii.finance_file where tenant_id = v_tenant) then raise exception 'a month is already closed, so this cannot be changed here'; end if;
  update pii.legal_entity set takes_fees = false where tenant_id = v_tenant and takes_fees and id <> p_entity;
  update pii.legal_entity set takes_fees = true where id = p_entity and not takes_fees;
end $$;

-- What the accountant calls one of our ledgers in that entity's Tally; empty goes back to our name.
create or replace function public.finance_file_name_set(p_entity uuid, p_ledger text, p_name text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ours text := btrim(coalesce(p_ledger, '')); v_name text := btrim(coalesce(p_name, ''));
begin
  perform internal.finance_founder();
  if v_ours = '' or length(v_ours) > 200 or length(v_name) > 200 then raise exception 'say the ledger''s name in Tally, in 200 letters or fewer'; end if;
  update pii.legal_entity set tally_names = case when v_name in ('', v_ours) then tally_names - v_ours else tally_names || jsonb_build_object(v_ours, v_name) end
  where id = p_entity and tenant_id = public.my_tenant();
  if not found then raise exception 'choose the legal entity'; end if;
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.finance_entity_named(), internal.finance_ref(text), internal.finance_book(uuid, date, date), internal.finance_file_lines(uuid, date), internal.finance_file_waits(uuid, date), public.finance_file_get(date),
  public.finance_file_close(uuid, date, integer, numeric), public.finance_file_bank_set(uuid), public.finance_file_name_set(uuid, text, text) from public;
revoke all on pii.finance_file from public;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'app_web', 'app_engine'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.finance_file from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_file_get(date), public.finance_file_close(uuid, date, integer, numeric), public.finance_file_bank_set(uuid), public.finance_file_name_set(uuid, text, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'finance_file', null, null, null, 'school_wide', 'each entity''s closed months as given to Tally, no person named; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
