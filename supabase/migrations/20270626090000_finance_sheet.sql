-- ADR 0311: the balance sheet. What each company owns, what it owes and the owners' money, on the last day of a month, from the same entries that make the
-- accountant's file (`internal.finance_book`), so it balances because every entry does.
--   * `pii.finance_journal`: a company's balances on the day before its books start, and the entries only the accountant can give (depreciation, income tax).
--     Never changed: a wrong one is taken back by a row that says so.
--   * `finance.sheet` (a setting) says which line of the sheet each ledger is on; `finance.entries` the entries the accountant gives.
--   * A kind of bank line now names its ledger, so owners, loans, deposits, tax paid and own transfers are in the books and in the accountant's file.
--
-- ADDITIVE ONLY. Written to run twice.

create table if not exists pii.finance_journal (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id),
  entity_id uuid not null references pii.legal_entity (id),
  kind text not null check (btrim(kind) <> ''),
  dated date not null,
  business text check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  note text check (btrim(note) <> '' and length(note) <= 300),
  reverses uuid unique references pii.finance_journal (id),
  said_by uuid not null references staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'opening') = (business is null))
);
comment on table pii.finance_journal is 'A company''s opening balances and the accountant''s entries, each adding to zero; added to, never changed (ADR 0311)';
create index if not exists finance_journal_entity on pii.finance_journal (entity_id, dated);
drop trigger if exists finance_journal_kept on pii.finance_journal;
create trigger finance_journal_kept before update or delete on pii.finance_journal for each row execute function internal.forbid_change();

insert into config (tenant_id, key, value, description)
select t.id, s.key, s.value, s.description from tenant t cross join (values
  ('finance.sheet', '[
    {"code": "assets", "side": "own", "name": "Furniture, computers and equipment", "ledger": "Furniture, computers and equipment", "grp": "Fixed Assets"},
    {"code": "deposits", "side": "own", "name": "Deposits given", "ledger": "Deposits given", "grp": "Deposits (Asset)"},
    {"code": "advances", "side": "own", "name": "Advances to staff", "ledger": "Advances to staff", "grp": "Loans & Advances (Asset)", "flip": "Staff advances paid back too much"},
    {"code": "fees", "side": "own", "name": "Fees families owe", "ledger": "Fees from parents", "grp": "Sundry Debtors"},
    {"code": "bank", "side": "own", "name": "Money in the bank", "ledger": "School bank account", "grp": "Bank Accounts", "flip": "Bank overdrawn"},
    {"code": "cash", "side": "own", "name": "Cash", "ledger": "Cash", "grp": "Cash-in-Hand", "flip": "Cash paid out but never recorded coming in"},
    {"code": "early", "side": "owe", "name": "Fees paid in advance", "ledger": "Fees from parents", "grp": "Fees paid in advance", "flip": "Fees earned, not yet due"},
    {"code": "vendors", "side": "owe", "name": "Bills to pay", "ledger": "Bills from before the books started", "grp": "Sundry Creditors", "flip": "Vendors paid ahead"},
    {"code": "pay", "side": "owe", "name": "Salaries, claims, PF and ESI to pay", "ledger": "Salaries to pay", "grp": "Current Liabilities", "flip": "Pay and claims paid ahead"},
    {"code": "tax", "side": "owe", "name": "GST, TDS and income tax to pay", "ledger": "Tax from before the books started", "grp": "Duties & Taxes", "flip": "Tax paid ahead"},
    {"code": "loans", "side": "owe", "name": "Loans", "ledger": "Loans", "grp": "Loans (Liability)", "flip": "Loans paid back too much"},
    {"code": "between", "side": "owe", "name": "Owed to our other company", "ledger": "Moved between our accounts", "grp": "Loans & Advances (Asset)", "ledgers": ["Current account: ", "Moved between our accounts"], "flip": "Owed by our other company"},
    {"code": "owners", "side": "owners", "name": "Put in by the owners", "ledger": "Owners'' account", "grp": "Capital Account"},
    {"code": "kept", "side": "owners", "name": "Profit from before the books started", "ledger": "Profit from before", "grp": "Reserves & Surplus"}
  ]'::jsonb, 'The balance sheet''s lines, in order: the side each is on, the ledger an opening balance goes to, the Tally group (or ledgers by their first words) it reads, and its name when it falls on the other side (ADR 0311)'),
  ('finance.entries', '[
    {"code": "depreciation", "name": "Depreciation", "ledger": "Furniture, computers and equipment", "grp": "Fixed Assets"},
    {"code": "tax", "name": "Income tax", "ledger": "Income tax to pay", "grp": "Duties & Taxes"}
  ]'::jsonb, 'Entries only the accountant can give: each is a cost under its name, and what it takes from or adds to what is owed (ADR 0311)')) s(key, value, description)
on conflict (tenant_id, key) do nothing;

update config c set value = (
  select jsonb_agg(h.v || case h.v ->> 'head' when 'Depreciation' then '{"entries": ["Depreciation"]}'::jsonb when 'Income tax' then '{"entries": ["Income tax"]}' else '{}' end order by h.ord)
  from jsonb_array_elements(c.value) with ordinality h(v, ord))
where c.key = 'finance.heads';

-- the ledger of each kind of bank line; a claim paid back and money returned to a family are in the books from the claim and the fee desk already
update config c set value = (
  select jsonb_agg(k.v || coalesce((select jsonb_build_object('ledger', x.ledger, 'grp', x.grp) from (values
    ('own_out', 'Moved between our accounts', 'Loans & Advances (Asset)'), ('own_in', 'Moved between our accounts', 'Loans & Advances (Asset)'),
    ('tax_out', 'Tax paid', 'Duties & Taxes'), ('dues_out', 'PF, ESI and other dues paid', 'Current Liabilities'),
    ('loan_out', 'Loans', 'Loans (Liability)'), ('loan_in', 'Loans', 'Loans (Liability)'),
    ('owner_out', 'Owners'' account', 'Capital Account'), ('owner_in', 'Owners'' account', 'Capital Account'),
    ('deposit_out', 'Deposits given', 'Deposits (Asset)'), ('deposit_in', 'Deposits given', 'Deposits (Asset)'),
    ('advance_out', 'Advances to staff', 'Loans & Advances (Asset)'), ('advance_in', 'Advances to staff', 'Loans & Advances (Asset)'),
    ('cash_out', 'Cash', 'Cash-in-Hand'), ('cash_in', 'Cash', 'Cash-in-Hand'),
    ('interest_in', 'Interest from the bank', 'Indirect Incomes'), ('vendor_in', 'Money back from vendors', 'Indirect Incomes'), ('other_in', 'Other income', 'Indirect Incomes')
  ) x(code, ledger, grp) where x.code = k.v ->> 'code'), '{}'::jsonb) order by k.ord)
  from jsonb_array_elements(c.value) with ordinality k(v, ord))
where c.key = 'finance.bank_kinds';

-- the heads' list, with the accountant's entries
create or replace function internal.finance_heads(p_tenant uuid) returns table (list text, name text, head text, level text, ord int, nth int)
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (l.list, n.name) l.list, n.name, h.v ->> 'head', h.v ->> 'level', h.ord::int, n.nth::int
  from config c cross join lateral jsonb_array_elements(c.value) with ordinality h(v, ord)
  cross join unnest(array['kinds', 'claims', 'salary', 'entries']) l(list)
  cross join lateral jsonb_array_elements_text(coalesce(h.v -> l.list, '[]')) with ordinality n(name, nth)
  where c.tenant_id = p_tenant and c.key = 'finance.heads'
  order by l.list, n.name, h.ord, n.nth
$$;

-- `internal.finance_lines` (ADR 0307), with the accountant's entries
create or replace function internal.finance_lines(p_tenant uuid, p_from date, p_to date)
returns table (side text, what text, head text, level text, ord int, business text, entity_id uuid, amount numeric, shared boolean, source text, source_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with tag as (
    select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t where t.tenant_id = p_tenant order by t.charge_id, t.expense_id, t.seq desc
  ), charge as (
    -- each charge read as what it is: a reversal as the charge it undoes
    select c.id, c.amount, t.business, t.entity_id, o.kind, o.benefit, o.kind = 'instalment' or coalesce(o.benefit in ('sibling', 'pay_in_full'), false) as yearly,
           date_trunc('month', coalesce(o.service_month, o.due_on))::date as month,
           date_trunc('month', f.starts_on)::date as first,
           (extract(year from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) * 12
            + extract(month from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) + 1)::int as months
    from fee_charge c join fee_charge o on o.id = coalesce(c.reverses, c.id) join tag t on t.charge_id = o.id join fee_plan f on f.id = o.plan_id
    where c.tenant_id = p_tenant
  ), line as (
    select 'income' as side, case when c.kind = 'instalment' then 'Tuition' when c.kind = 'one_time' then 'Admission and one-time fees' when c.kind = 'late_fee' then 'Late fees'
                                  when c.kind = 'benefit' then 'Discounts' else 'Monthly services' end as what, null::text as list, null::text as name, 'charge' as source, c.id as source_id, c.month,
           c.business, c.entity_id, case when c.yearly then round(c.amount * k.upto / c.months, 2) - round(c.amount * k.before / c.months, 2) else c.amount end as amount
    from charge c
    cross join lateral (select extract(year from age(p_from, c.first)) * 12 + extract(month from age(p_from, c.first)) as a,
                               extract(year from age(p_to, c.first)) * 12 + extract(month from age(p_to, c.first)) + 1 as z) d
    cross join lateral (select least(greatest(d.a, 0), c.months) as before, least(greatest(d.z, 0), c.months) as upto) k
    where case when c.yearly then k.upto > k.before else c.month between p_from and p_to end
    union all
    select 'cost', b.kind, 'kinds', b.kind, 'bill', b.id, b.for_month, b.business, b.entity_id, b.amount from pii.finance_bill b
    where b.tenant_id = p_tenant and b.cancelled_at is null and b.for_month between p_from and p_to
    union all
    select 'cost', 'Claims: ' || e.category, 'claims', e.category, 'claim', e.id, date_trunc('month', e.spent_on)::date, t.business, t.entity_id, e.amount from expense e join tag t on t.expense_id = e.id
    where e.tenant_id = p_tenant and internal.finance_claim_stands(e) and date_trunc('month', e.spent_on)::date between p_from and p_to
    union all
    select 'cost', case k.n when 1 then 'Salaries' else 'Employer''s share of PF, ESI and LWF' end, 'salary', p.level, 'payslip', p.id, p.month, p.business, p.entity_id, case k.n when 1 then p.pay else p.employer end
    from pii.payslip p cross join (values (1), (2)) k(n)
    where p.tenant_id = p_tenant and p.closed_at is not null and p.month between p_from and p_to
    union all
    -- the tax inside an invoiced fee was never the school's
    select 'income', 'GST in these fees, owed to the government', null, null, 'invoice', i.id, i.for_month, i.business, i.entity_id, (i.cgst + i.sgst) * case i.kind when 'invoice' then -1 else 1 end
    from pii.finance_invoice i where i.tenant_id = p_tenant and i.for_month between p_from and p_to
    union all
    -- what the bank paid the school that no family or bill stands behind, such as interest (ADR 0310)
    select 'income', k.v ->> 'name', null, null, 'bank', u.id, date_trunc('month', l.line_on)::date, u.business, a.entity_id, u.amount
    from pii.bank_use u join pii.fee_bank_line l on l.id = u.in_id join pii.bank_account a on a.id = l.account_id
    join config c on c.tenant_id = u.tenant_id and c.key = 'finance.bank_kinds' cross join lateral jsonb_array_elements(c.value) k(v)
    where u.tenant_id = p_tenant and u.undone_at is null and k.v ->> 'code' = u.kind and (k.v ->> 'income')::boolean and date_trunc('month', l.line_on)::date between p_from and p_to
    union all
    -- the accountant's own entries: depreciation and income tax (ADR 0311)
    select 'cost', j.ledger, 'entries', j.ledger, 'journal', e.id, date_trunc('month', e.dated)::date, e.business, e.entity_id, j.amount
    from pii.finance_journal e cross join lateral jsonb_to_recordset(e.lines) j(ledger text, grp text, amount numeric)
    where e.tenant_id = p_tenant and e.kind <> 'opening' and j.grp = 'Indirect Expenses' and e.reverses is null and not exists (select from pii.finance_journal r where r.reverses = e.id)
      and date_trunc('month', e.dated)::date between p_from and p_to
  ), named as (
    -- each cost under its head; a name under no head is said to be so, never left out
    select l.*, case when l.side = 'cost' then coalesce(h.head, 'Not sorted yet') else l.what end as head,
           case when l.side = 'cost' then coalesce(h.level, 'central') else 'income' end as level, case when l.side = 'cost' then coalesce(h.ord, 1000) else 0 end as ord
    from line l left join internal.finance_heads(p_tenant) h on h.list = l.list and h.name = l.name
  )
  select n.side, n.what, n.head, n.level, n.ord, k.business, n.entity_id, k.amount, k.shared, n.source, n.source_id
  from named n
  -- the founders' split in force that month: people by their hours, the campuses by their space; the office's costs are never split
  left join lateral (
    select e.v from config c cross join lateral jsonb_array_elements(c.value) e(v)
    where n.side = 'cost' and n.business = 'shared' and c.tenant_id = p_tenant and c.key = 'finance.split'
      and e.v ->> 'basis' = case when n.list = 'salary' then 'hours' when n.level = 'campus' then 'space' end and e.v ->> 'from' <= to_char(n.month, 'YYYY-MM')
    order by e.v ->> 'from' desc limit 1) s on true
  cross join lateral (
    select n.business, n.amount, false as shared where s.v is null
    union all
    -- cut at running totals, so the parts add up to the cost to the paisa
    select b.code, round(n.amount * b.upto / 100, 2) - round(n.amount * (b.upto - b.pct) / 100, 2), true
    from (select x.code, x.pct, sum(x.pct) over (order by x.ord) as upto
          from (select u.code, u.ord, coalesce((s.v ->> u.code)::numeric, 0) as pct from unnest(array['school', 'daycare', 'clubs', 'transport']) with ordinality u(code, ord)) x) b
    where s.v is not null and b.pct > 0) k
$$;

-- `finance_entries_get` (ADR 0307), with the accountant's entries
create or replace function public.finance_entries_get(p_from date, p_to date, p_entity uuid, p_head text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant();
begin
  perform internal.finance_founder();
  if p_from is null or p_to is null or p_to < p_from or p_to >= p_from + interval '3 years' then raise exception 'choose the months'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.source_id || ':' || l.what || ':' || l.business, 'source', l.source, 'what', l.what, 'business', l.business, 'shared', l.shared, 'amount', l.amount,
             'entity', n.name, 'who', d.who, 'family_id', d.family_id, 'no', d.no, 'detail', d.detail, 'ref', d.ref, 'day', d.day, 'whole', d.whole, 'received', d.received, 'paid_on', d.paid_on, 'paid_ref', d.paid_ref)
           order by d.day, d.who, l.source_id, l.what, l.business)
    from internal.finance_lines(v_tenant, date_trunc('month', p_from)::date, date_trunc('month', p_to)::date) l
    left join pii.legal_entity n on n.id = l.entity_id
    left join lateral (
      select concat_ws(' ', h.first_name, pii.family_name(c.family_id)) as who, k.no, c.label as detail, null::text as ref, c.due_on as day, c.amount as whole,
             (select coalesce(sum(s.amount), 0) from pii.finance_split s where s.charge_id = c.id) as received, null::date as paid_on, null::text as paid_ref, c.family_id
      from fee_charge c left join child k on k.id = c.child_id left join pii.child h on h.child_id = c.child_id where l.source = 'charge' and c.id = l.source_id
      union all
      select b.vendor, null, b.note, b.bill_no, b.billed_on, b.amount, null, b.paid_on, b.paid_ref, null from pii.finance_bill b where l.source = 'bill' and b.id = l.source_id
      union all
      select e.vendor, null, concat_ws(', ', e.subcategory, e.note), 'Claim by ' || coalesce(p.name, 'staff'), e.spent_on, e.amount, null, e.paid_on, e.payment_ref, null
      from expense e left join pii.staff p on p.staff_id = e.claimant_id where l.source = 'claim' and e.id = l.source_id
      union all
      select p.name, null, 'Pay of ' || to_char(q.month, 'FMMonth YYYY'), null, (q.month + interval '1 month' - interval '1 day')::date, q.pay + q.employer, null, q.paid_on, q.paid_ref, null
      from pii.payslip q join pii.staff p on p.staff_id = q.staff_id where l.source = 'payslip' and q.id = l.source_id
      union all
      select i.bill_to, null, 'GST inside the fee', i.number, i.issued_on, i.cgst + i.sgst, null, null, null, i.family_id
      from pii.finance_invoice i where l.source = 'invoice' and i.id = l.source_id
      union all
      select coalesce(nullif(b.narration, ''), 'The bank'), null, u.note, nullif(b.reference, ''), b.line_on, b.amount, null, b.line_on, nullif(b.reference, ''), null
      from pii.bank_use u join pii.fee_bank_line b on b.id = u.in_id where l.source = 'bank' and u.id = l.source_id
      union all
      select 'Entry for the accountant', null, e.note, null, e.dated, l.amount, null, e.dated, 'no money moves', null from pii.finance_journal e where l.source = 'journal' and e.id = l.source_id) d on true
    where l.head = p_head and l.amount <> 0 and (p_entity is null or l.entity_id = p_entity)), '[]');
end $$;

-- `internal.finance_book` (ADR 0288): fees are the fees alone (interest and other income are the bank's lines), and every other kind of bank line has its entry
create or replace function internal.finance_book(p_entity uuid, p_from date, p_to date)
 RETURNS TABLE(key text, dated date, ledger text, grp text, business text, amount numeric, about text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
  with me as (
    select e.*, (select r.id from pii.legal_entity r where r.tenant_id = e.tenant_id and r.takes_fees) as bank_of,
           (p_to + interval '1 month' - interval '1 day')::date as upto
    from pii.legal_entity e where e.id = p_entity
  ), tag as (
    select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t join me on t.tenant_id = me.tenant_id order by t.charge_id, t.expense_id, t.seq desc
  ), month as (
    select m::date as m, (m + interval '1 month' - interval '1 day')::date as last from generate_series(p_from, p_to, interval '1 month') m
  ), fee as (
    select m.m, m.last, l.what, l.business, sum(l.amount) as amount from me cross join month m
    cross join lateral internal.finance_lines(me.tenant_id, m.m, m.m) l where l.source = 'charge' and l.entity_id = me.id group by 1, 2, 3, 4
  ), got as (
    -- money from parents: a payment's split on a day, by the entity that earned it (money for no charge yet is held by the entity it was paid to)
    select s.payment_id, s.on_date, case when p.route = 'cash' then 'Cash' else 'School bank account' end as into_ledger, p.receipt_no, p.reverses is not null as back,
           coalesce(t.entity_id, me.bank_of) as entity, sum(s.amount) as amount
    from pii.finance_split s join me on s.tenant_id = me.tenant_id join fee_payment p on p.id = s.payment_id left join tag t on t.charge_id = s.charge_id
    where p.route <> 'brought_forward' and s.on_date between p_from and me.upto group by 1, 2, 3, 4, 5, 6 having sum(s.amount) <> 0
  ), claim as (
    select e.id, e.category, e.spent_on, e.paid_on, e.payment_mode, e.payment_ref, e.amount, t.business, t.entity_id,
           (select coalesce((select a.entity_id from pii.bank_use u join pii.bank_out o on o.id = u.out_id join pii.bank_account a on a.id = o.account_id where u.payslip_id = q.id and u.undone_at is null), q.entity_id)
            from pii.payslip q where e.id = any (q.claim_ids)) as payer
    from expense e join tag t on t.expense_id = e.id where internal.finance_claim_stands(e)
  ), slip as (
    select q.*, (q.month + interval '1 month' - interval '1 day')::date as last from pii.payslip q where q.entity_id = p_entity and q.closed_at is not null
  ), line as (
    -- a month's fees: what the profit and loss calls earned
    select 'fees:' || to_char(f.m, 'YYYY-MM') as key, f.last as dated, f.what as ledger, 'Direct Incomes' as grp, f.business, -f.amount as amount, 'Fees earned in ' || to_char(f.m, 'FMMonth YYYY') as about
    from fee f
    union all
    select 'fees:' || to_char(f.m, 'YYYY-MM'), f.last, 'Fees from parents', 'Sundry Debtors', null, sum(f.amount), 'Fees earned in ' || to_char(f.m, 'FMMonth YYYY')
    from fee f group by f.m, f.last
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
    from pii.finance_bill b join month m on m.m = b.for_month left join internal.finance_heads(b.tenant_id) h on h.list = 'kinds' and h.name = b.kind
    cross join lateral (values (1, b.kind, case h.level when 'asset' then 'Fixed Assets' when 'advance' then 'Loans & Advances (Asset)' else 'Indirect Expenses' end, b.amount), (2, btrim(b.vendor), 'Sundry Creditors', -b.amount)) k(n, ledger, grp, amount)
    where b.entity_id = p_entity and b.cancelled_at is null
    union all
    select 'bill-paid:' || b.id, b.paid_on, k.ledger, k.grp, null, k.amount, 'Bill' || coalesce(' ' || b.bill_no, '') || ' paid' || internal.finance_ref(b.paid_ref)
    from pii.finance_bill b join me on b.tenant_id = me.tenant_id join pii.legal_entity bears on bears.id = b.entity_id
    join pii.legal_entity pays on pays.id = coalesce((select a.entity_id from pii.bank_use u join pii.bank_out o on o.id = u.out_id join pii.bank_account a on a.id = o.account_id where u.bill_id = b.id and u.undone_at is null), b.entity_id)
    cross join lateral (
      select case when bears.id = me.id then btrim(b.vendor) else 'Current account: ' || bears.name end, case when bears.id = me.id then 'Sundry Creditors' else 'Loans & Advances (Asset)' end, case when bears.id = me.id then b.amount else b.amount - b.tds_amount end
      union all
      select case when pays.id <> me.id then 'Current account: ' || pays.name when b.paid_ref ilike '%cash%' then 'Cash' else 'School bank account' end,
             case when pays.id <> me.id then 'Loans & Advances (Asset)' when b.paid_ref ilike '%cash%' then 'Cash-in-Hand' else 'Bank Accounts' end, b.tds_amount - b.amount
      union all
      select 'TDS to pay', 'Duties & Taxes', -b.tds_amount where bears.id = me.id
    ) k(ledger, grp, amount)
    where me.id in (bears.id, pays.id) and b.cancelled_at is null and b.paid_on between p_from and me.upto
    union all
    -- staff claims, on the day the money was spent; then paid, by the entity that paid them
    select 'claim:' || c.id, c.spent_on, k.ledger, k.grp, case k.n when 1 then c.business end, k.amount, 'Staff claim'
    from claim c cross join me left join internal.finance_heads(me.tenant_id) h on h.list = 'claims' and h.name = c.category
    cross join lateral (values (1, 'Claims: ' || c.category, case h.level when 'asset' then 'Fixed Assets' when 'advance' then 'Loans & Advances (Asset)' else 'Indirect Expenses' end, c.amount), (2, 'Staff claims to pay', 'Current Liabilities', -c.amount)) k(n, ledger, grp, amount)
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
    from pii.payslip q join me on q.tenant_id = me.tenant_id join pii.legal_entity bears on bears.id = q.entity_id
    join pii.legal_entity pays on pays.id = coalesce((select a.entity_id from pii.bank_use u join pii.bank_out o on o.id = u.out_id join pii.bank_account a on a.id = o.account_id where u.payslip_id = q.id and u.undone_at is null), q.entity_id)
    cross join lateral (
      select case when bears.id = me.id then 'Salaries to pay' else 'Current account: ' || bears.name end, case when bears.id = me.id then 'Current Liabilities' else 'Loans & Advances (Asset)' end, q.pay - q.kept
      union all
      select case when pays.id = me.id then 'School bank account' else 'Current account: ' || pays.name end, case when pays.id = me.id then 'Bank Accounts' else 'Loans & Advances (Asset)' end, q.kept - q.pay
    ) k(ledger, grp, amount)
    where me.id in (bears.id, pays.id) and q.closed_at is not null and q.paid_on between p_from and me.upto group by q.paid_on, q.paid_ref, k.ledger, k.grp
    union all
    -- a bank line that is neither a fee, a bill nor pay, under the ledger its kind names; a kind with no ledger is in the books already (ADR 0311)
    select 'bank:' || b.id, b.line_on, k.ledger, k.grp, k.business, k.amount, b.name || internal.finance_ref(b.reference)
    from me cross join lateral (
      select u.id, u.business, coalesce(o.line_on, i.line_on) as line_on, coalesce(o.reference, i.reference) as reference, k.v ->> 'name' as name, k.v ->> 'ledger' as ledger, k.v ->> 'grp' as grp,
             case when u.out_id is null then -u.amount else u.amount end as amount
      from pii.bank_use u left join pii.bank_out o on o.id = u.out_id left join pii.fee_bank_line i on i.id = u.in_id join pii.bank_account a on a.id = coalesce(o.account_id, i.account_id)
      join config c on c.tenant_id = u.tenant_id and c.key = 'finance.bank_kinds' cross join lateral jsonb_array_elements(c.value) k(v)
      where u.tenant_id = me.tenant_id and a.entity_id = me.id and u.undone_at is null and k.v ->> 'code' = u.kind and k.v ? 'ledger' and coalesce(o.line_on, i.line_on) between p_from and me.upto) b
    cross join lateral (values (b.ledger, b.grp, b.business, b.amount), ('School bank account', 'Bank Accounts', null, -b.amount)) k(ledger, grp, business, amount)
  )
  select l.key, l.dated, l.ledger, l.grp, l.business, sum(l.amount), l.about from line l group by l.key, l.dated, l.ledger, l.grp, l.business, l.about having sum(l.amount) <> 0
$$;

-- the founders' balance sheet on the last day of a month: each company, and both together with what they owe each other cancelled out
create or replace function public.finance_sheet_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_month date := date_trunc('month', p_month)::date; v_day date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
begin
  perform internal.finance_founder();
  if v_month is null then raise exception 'choose the month'; end if;
  return (
    with live as (
      select j.* from pii.finance_journal j where j.tenant_id = v_tenant and j.reverses is null and not exists (select from pii.finance_journal r where r.reverses = j.id)
    ), own as (
      select e.id, e.name, o.id as opening_id, o.dated from pii.legal_entity e left join live o on o.entity_id = e.id and o.kind = 'opening' where e.tenant_id = v_tenant
    ), spec as (
      select s.v ->> 'code' as code, s.v ->> 'side' as side, s.v ->> 'name' as name, s.v ->> 'flip' as flip, s.v ->> 'grp' as grp, s.v -> 'ledgers' as ledgers, s.ord
      from config c cross join lateral jsonb_array_elements(c.value) with ordinality s(v, ord) where c.tenant_id = v_tenant and c.key = 'finance.sheet'
    ), entry as (
      -- money the school owns or spent is above zero; money it owes, was given or earned is below
      select o.id as entity_id, b.ledger, b.grp, b.amount from own o cross join lateral internal.finance_book(o.id, (o.dated + 1), v_month) b where o.dated < v_day
      union all
      select o.id, l.ledger, l.grp, l.amount from own o join live j on j.entity_id = o.id and (j.id = o.opening_id or j.kind <> 'opening' and j.dated > o.dated) and j.dated <= v_day
      cross join lateral jsonb_to_recordset(j.lines) l(ledger text, grp text, amount numeric)
    ), sorted as (
      select n.entity_id, case when n.grp in ('Direct Incomes', 'Indirect Incomes', 'Indirect Expenses') then 'profit' else coalesce(s.code, 'other') end as code, n.amount
      from entry n left join lateral (
        select x.code from spec x where case when x.ledgers is null then x.grp = n.grp else exists (select from jsonb_array_elements_text(x.ledgers) w where starts_with(n.ledger, w)) end
        order by x.ledgers is null, x.ord limit 1) s on true
    ), due as (
      -- what families were asked for and had not paid, on that day and on the day the books start from
      select o.id as entity_id, d.day, coalesce(sum(greatest(w.owed - coalesce(p.paid, 0), 0)), 0) as amount
      from own o cross join lateral (select v_day as day union select o.dated) d join lateral (select distinct on (t.charge_id) t.charge_id, t.entity_id from pii.finance_tag t where t.tenant_id = v_tenant and t.charge_id is not null order by t.charge_id, t.seq desc) g on g.entity_id = o.id
      join fee_charge c on c.id = g.charge_id join lateral (select w.owed from internal.finance_owed(c.family_id) w where w.charge_id = c.id) w on true
      left join lateral (select sum(s.amount) as paid from pii.finance_split s where s.charge_id = c.id and s.on_date <= d.day) p on true
      where o.dated <= v_day and c.due_on <= d.day and c.reverses is null group by o.id, d.day
    ), whole as (
      -- fees due and fees in advance are two lines, never one difference
      select entity_id, code, amount from sorted where code <> 'fees'
      union all select entity_id, 'early', amount from sorted where code = 'fees'
      union all select entity_id, k.code, k.sign * amount from due cross join (values ('fees', 1), ('early', -1)) k(code, sign) where due.day = v_day
    ), line as (
      select w.entity_id::text as entity, w.code, sum(w.amount) as amount from whole w group by 1, 2 having sum(w.amount) <> 0
      union all
      select 'all', w.code, sum(w.amount) from whole w group by 2 having sum(w.amount) <> 0
    )
    select jsonb_build_object(
      'day', v_day,
      'entities', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'from', o.dated + 1, 'opening', (
          select jsonb_object_agg(x.code, x.amount) from (
            select l.v ->> 'code' as code, sum((l.v ->> 'amount')::numeric) as amount from live j cross join lateral jsonb_array_elements(j.lines) l(v) where j.id = o.opening_id group by 1) x),
          'fees_then', coalesce((select d.amount from due d where d.entity_id = o.id and d.day = o.dated), 0),
          -- what stands between the figures and the truth
          'waits', to_jsonb(array(select w from unnest(internal.finance_file_waits(o.id, v_month)) w where w in ('bank', 'unsaid', 'pay'))),
          'bank', (
            select jsonb_build_object('books', coalesce((select sum(s.amount) from sorted s where s.entity_id = o.id and s.code = 'bank'), 0), 'says', sum(b.says), 'on', min(b.upto),
                                      'unsaid', count(*) filter (where b.upto is null), 'short', count(*) filter (where b.upto is distinct from v_day), 'open', sum(b.open))
            from (
              select least(st.to_on, v_day) as upto,
                     st.closes + coalesce((select sum(x.amount) from pii.bank_out x where x.account_id = a.id and x.line_on > v_day and x.line_on <= st.to_on), 0)
                               - coalesce((select sum(x.amount) from pii.fee_bank_line x where x.account_id = a.id and x.line_on > v_day and x.line_on <= st.to_on), 0) as says,
                     (select count(*) from pii.bank_out x where x.account_id = a.id and x.line_on <= v_day and not exists (select from pii.bank_use u where u.out_id = x.id and u.undone_at is null))
                     + (select count(*) from pii.fee_bank_line x where x.account_id = a.id and x.line_on <= v_day and not exists (select from fee_bank_match m where m.line_id = x.id and m.payment_id is not null)
                        and not exists (select from pii.bank_use u where u.in_id = x.id and u.undone_at is null)) as open
              from pii.bank_account a left join lateral (
                select f.to_on, f.closes from fee_bank_statement f where f.account_id = a.id and f.from_on <= v_day order by f.to_on desc, f.created_at desc limit 1) st on true
              where a.entity_id = o.id) b)
        ) order by o.name), '[]') from own o),
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('entity', l.entity, 'code', l.code,
            'side', case when l.code = 'profit' then 'owners' when s.code is null then case when l.amount > 0 then 'own' else 'owe' end when s.flip is null then s.side
                         when s.side = 'own' and l.amount < 0 then 'owe' when s.side = 'owe' and l.amount > 0 then 'own' else s.side end,
            'name', case when l.code = 'profit' then 'Profit since the books started' when s.code is null then 'Not sorted yet'
                         when s.side = 'own' and l.amount < 0 or s.side = 'owe' and l.amount > 0 then coalesce(s.flip, s.name) else s.name end,
            'amount', l.amount) order by coalesce(s.ord, 1000), l.code), '[]') from line l left join spec s on s.code = l.code),
      'spec', (select jsonb_agg(jsonb_build_object('code', s.code, 'side', s.side, 'name', s.name) order by s.ord) from spec s),
      'kinds', coalesce((select jsonb_agg(jsonb_build_object('code', k.v ->> 'code', 'name', k.v ->> 'name') order by k.ord) from config c cross join lateral jsonb_array_elements(c.value) with ordinality k(v, ord)
                         where c.tenant_id = v_tenant and c.key = 'finance.entries'), '[]'),
      'entries', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'entity', o.name, 'what', j.lines -> 0 ->> 'ledger', 'dated', j.dated, 'amount', j.lines -> 0 -> 'amount', 'note', j.note, 'who', p.name) order by j.dated desc, j.created_at desc)
                           from live j join own o on o.id = j.entity_id left join pii.staff p on p.staff_id = j.said_by where j.kind <> 'opening' and j.dated <= v_day), '[]')));
end $$;

-- a company's balances on the last day of the month before its books start: the accountant's figures, which must balance. Said again, the new ones stand.
create or replace function public.finance_opening_save(p_entity uuid, p_dated date, p_figures jsonb, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_old uuid; v_lines jsonb; v_off numeric; v_from date := p_dated + 1; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity'; end if;
  if p_dated is null or v_from <> date_trunc('month', v_from)::date or p_dated > internal.school_day(v_tenant, now()) + 31 then raise exception 'the balances are those of the last day of a month'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_file:' || v_tenant, 0));
  if exists (select from pii.finance_file f join pii.legal_entity e on e.id = f.entity_id where e.id = p_entity and e.books_from <> v_from) then
    raise exception 'a month of this company is closed already: its books cannot start on another day';
  end if;
  if jsonb_typeof(p_figures) is distinct from 'object' or exists (select from jsonb_each(p_figures) f where jsonb_typeof(f.value) <> 'number'
       or not exists (select from config c cross join lateral jsonb_array_elements(c.value) s(v) where c.tenant_id = v_tenant and c.key = 'finance.sheet' and s.v ->> 'code' = f.key)) then
    raise exception 'type each balance as a number';
  end if;
  -- "fees in advance" is kept on the parents' ledger with what they owe; the sheet reads the two apart
  select jsonb_agg(jsonb_build_object('code', s.v ->> 'code', 'ledger', s.v ->> 'ledger', 'grp', case when s.v ->> 'code' = 'early' then 'Sundry Debtors' else s.v ->> 'grp' end,
                                      'amount', round(f.value::text::numeric, 2) * case when s.v ->> 'side' = 'own' then 1 else -1 end) order by s.ord),
         sum(round(f.value::text::numeric, 2) * case when s.v ->> 'side' = 'own' then 1 else -1 end)
    into v_lines, v_off
  from jsonb_each(p_figures) f join config c on c.tenant_id = v_tenant and c.key = 'finance.sheet' cross join lateral jsonb_array_elements(c.value) with ordinality s(v, ord)
  where s.v ->> 'code' = f.key and f.value::text::numeric <> 0;
  if v_off <> 0 then raise exception 'these balances do not balance: what is owned is % than what is owed and the owners'' money', case when v_off > 0 then v_off || ' more' else -v_off || ' less' end; end if;
  select j.id into v_old from pii.finance_journal j where j.entity_id = p_entity and j.kind = 'opening' and j.reverses is null and not exists (select from pii.finance_journal r where r.reverses = j.id);
  if v_old is not null then
    if v_note is null then raise exception 'say why the balances change'; end if;
    insert into pii.finance_journal (tenant_id, entity_id, kind, dated, lines, note, reverses, said_by) select v_tenant, p_entity, 'opening', j.dated, '[]', v_note, j.id, v_me from pii.finance_journal j where j.id = v_old;
  end if;
  insert into pii.finance_journal (tenant_id, entity_id, kind, dated, lines, note, said_by) values (v_tenant, p_entity, 'opening', p_dated, coalesce(v_lines, '[]'), v_note, v_me);
  update pii.legal_entity set books_from = v_from where id = p_entity and books_from <> v_from;
end $$;

-- an entry only the accountant can give, on the last day of its month
create or replace function public.finance_entry_add(p_entity uuid, p_kind text, p_month date, p_amount numeric, p_business text, p_note text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); k jsonb; v_id uuid; v_day date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date; v_start date;
begin
  select e.v into k from config c cross join lateral jsonb_array_elements(c.value) e(v) where c.tenant_id = v_tenant and c.key = 'finance.entries' and e.v ->> 'code' = p_kind;
  if k is null then raise exception 'choose what the entry is'; end if;
  select j.dated into v_start from pii.finance_journal j where j.entity_id = p_entity and j.tenant_id = v_tenant and j.kind = 'opening' and j.reverses is null and not exists (select from pii.finance_journal r where r.reverses = j.id);
  if v_start is null then raise exception 'type this company''s opening balances first'; end if;
  if v_day is null or v_day <= v_start then raise exception 'choose a month after the books start'; end if;
  if v_day > internal.school_day(v_tenant, now()) + 31 then raise exception 'that month has not come yet'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000000 or p_amount <> round(p_amount, 2) then raise exception 'type the amount'; end if;
  if coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'choose the business'; end if;
  insert into pii.finance_journal (tenant_id, entity_id, kind, dated, business, lines, note, said_by) values (v_tenant, p_entity, p_kind, v_day, p_business,
    jsonb_build_array(jsonb_build_object('ledger', k ->> 'name', 'grp', 'Indirect Expenses', 'amount', p_amount), jsonb_build_object('ledger', k ->> 'ledger', 'grp', k ->> 'grp', 'amount', -p_amount)),
    nullif(btrim(coalesce(p_note, '')), ''), v_me) returning id into v_id;
  return v_id;
end $$;

create or replace function public.finance_entry_undo(p_id uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); j pii.finance_journal;
begin
  select * into j from pii.finance_journal where id = p_id and tenant_id = public.my_tenant() and kind <> 'opening' and reverses is null for update;
  if not found then raise exception 'that entry was not found'; end if;
  if exists (select from pii.finance_journal where reverses = p_id) then raise exception 'that entry is already taken back'; end if;
  if nullif(btrim(coalesce(p_why, '')), '') is null then raise exception 'say why it is taken back'; end if;
  insert into pii.finance_journal (tenant_id, entity_id, kind, dated, business, lines, note, reverses, said_by) values (j.tenant_id, j.entity_id, j.kind, j.dated, j.business, '[]', btrim(p_why), j.id, v_me);
end $$;

revoke all on function internal.finance_heads(uuid), internal.finance_lines(uuid, date, date), internal.finance_book(uuid, date, date), public.finance_sheet_get(date), public.finance_opening_save(uuid, date, jsonb, text),
  public.finance_entry_add(uuid, text, date, numeric, text, text), public.finance_entry_undo(uuid, text) from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.finance_journal from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_sheet_get(date), public.finance_opening_save(uuid, date, jsonb, text), public.finance_entry_add(uuid, text, date, numeric, text, text),
      public.finance_entry_undo(uuid, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'finance_journal', null, null, null, 'school_wide', 'each company''s opening balances and the accountant''s entries; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
