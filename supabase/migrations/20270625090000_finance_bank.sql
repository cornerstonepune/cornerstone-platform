-- ADR 0310: the bank, both ways. Every line of the school's bank accounts is held, adds up to the bank's own balance, and is explained: a fee, a bill, a
-- salary, or a kind a founder picks. What no one has explained is a list a founder works down to nothing.
--   * `pii.bank_account`: the school's accounts, each one legal entity's. A statement is of one account.
--   * `pii.bank_out`: the lines of money paid out, which only founders read (they carry salaries). Money in stays in `pii.fee_bank_line`, the office's list.
--   * `pii.bank_use`: what a line was. A line paid several bills or salaries has a row for each; together they are the line's whole amount. Undone, never deleted.
--   * `finance.bank_kinds` (a setting) names what is neither a cost nor a fee: money between own accounts, owners, loans, deposits, taxes.
--   * An expense seen first in the bank is a bill like any other, made and paid in one step (`from_bank`), so the profit and loss reads one list.
--
-- ADDITIVE ONLY. Written to run twice.

create table if not exists pii.bank_account (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 60),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  entity_id uuid not null references pii.legal_entity (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, last4)
);
comment on table pii.bank_account is 'The school''s bank accounts, each one legal entity''s; the last four digits only (ADR 0310)';

alter table fee_bank_statement add column if not exists account_id uuid references pii.bank_account (id);
alter table fee_bank_statement add column if not exists opens numeric(14, 2);
alter table fee_bank_statement add column if not exists closes numeric(14, 2);
comment on column fee_bank_statement.opens is 'The balance before the file''s first line, and `closes` after its last: the bank''s own figures (ADR 0310)';

alter table pii.fee_bank_line add column if not exists account_id uuid references pii.bank_account (id);
alter table pii.fee_bank_line add column if not exists nth int not null default 1 check (nth > 0);
comment on column pii.fee_bank_line.nth is 'The same line twice on one day is two payments: which of them this is (ADR 0310)';
alter table pii.fee_bank_line drop constraint if exists fee_bank_line_tenant_id_line_on_amount_narration_reference_key;
create unique index if not exists fee_bank_line_once on pii.fee_bank_line (tenant_id, account_id, line_on, amount, narration, reference, nth) nulls not distinct;

create table if not exists pii.bank_out (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id) on delete cascade,
  statement_id uuid not null references fee_bank_statement (id),
  account_id uuid not null references pii.bank_account (id),
  line_on date not null,
  amount numeric(12, 2) not null check (amount > 0),
  narration text not null default '',
  reference text not null default '',
  nth int not null default 1 check (nth > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table pii.bank_out is 'Money paid out of the school''s bank accounts, as the bank says it; founders only (ADR 0310)';
create unique index if not exists bank_out_once on pii.bank_out (account_id, line_on, amount, narration, reference, nth);

create table if not exists pii.bank_use (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id) on delete cascade,
  out_id uuid references pii.bank_out (id),
  in_id uuid references pii.fee_bank_line (id),
  amount numeric(12, 2) not null check (amount > 0),
  bill_id uuid references pii.finance_bill (id),
  payslip_id uuid references pii.payslip (id),
  kind text check (btrim(kind) <> ''),
  business text check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  note text check (btrim(note) <> '' and length(note) <= 300),
  paid_here boolean not null default false,
  said_by uuid not null references staff (id),
  undone_at timestamptz,
  undone_by uuid references staff (id),
  undone_why text check (btrim(undone_why) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(out_id, in_id) = 1),
  check (num_nonnulls(bill_id, payslip_id, kind) = 1),
  check (in_id is null or kind is not null),
  check (num_nonnulls(undone_at, undone_by, undone_why) in (0, 3))
);
comment on column pii.bank_use.paid_here is 'The bill was open until this line marked it paid: undoing the line opens it again';
comment on table pii.bank_use is 'What a bank line was: bills, salaries, or a kind of finance.bank_kinds; the live rows of a line are its whole amount (ADR 0310)';
create index if not exists bank_use_out on pii.bank_use (out_id) where undone_at is null;
create unique index if not exists bank_use_in on pii.bank_use (in_id) where undone_at is null;
create unique index if not exists bank_use_bill on pii.bank_use (bill_id) where undone_at is null;
create unique index if not exists bank_use_payslip on pii.bank_use (payslip_id) where undone_at is null;

alter table pii.finance_bill add column if not exists from_bank boolean not null default false;
comment on column pii.finance_bill.from_bank is 'Made from a line of the bank statement, paid by it: undoing the line cancels it (ADR 0310)';

insert into config (tenant_id, key, value, description)
select t.id, 'finance.bank_kinds', '[
  {"code": "claim_out", "way": "out", "name": "Staff claim paid back (counted as a cost already)"},
  {"code": "own_out", "way": "out", "name": "Moved to another account of ours"},
  {"code": "tax_out", "way": "out", "name": "Tax paid to the government (GST, TDS, income tax)"},
  {"code": "dues_out", "way": "out", "name": "PF, ESI, professional tax or LWF paid"},
  {"code": "loan_out", "way": "out", "name": "Loan paid back, without its interest"},
  {"code": "owner_out", "way": "out", "name": "Paid to an owner"},
  {"code": "deposit_out", "way": "out", "name": "Deposit given, to come back"},
  {"code": "advance_out", "way": "out", "name": "Advance to staff, to come back"},
  {"code": "family_out", "way": "out", "name": "Money returned to a family"},
  {"code": "cash_out", "way": "out", "name": "Cash taken out"},
  {"code": "own_in", "way": "in", "name": "Moved from another account of ours"},
  {"code": "owner_in", "way": "in", "name": "Put in by an owner"},
  {"code": "loan_in", "way": "in", "name": "Loan received"},
  {"code": "deposit_in", "way": "in", "name": "Deposit that came back"},
  {"code": "advance_in", "way": "in", "name": "Staff advance paid back"},
  {"code": "cash_in", "way": "in", "name": "Cash put in the bank"},
  {"code": "interest_in", "way": "in", "name": "Interest from the bank", "income": true},
  {"code": "vendor_in", "way": "in", "name": "Money back from vendors", "income": true},
  {"code": "other_in", "way": "in", "name": "Other income", "income": true}
]'::jsonb, 'What a bank line can be when it is no fee, bill or salary; "income" ones count in the profit and loss (ADR 0310).'
from tenant t on conflict (tenant_id, key) do nothing;

-- a line is the bank's word and never changes; what it was is undone, never edited or deleted
create or replace function internal.bank_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_marks text[] := array['updated_at'] || case when tg_table_name = 'bank_use' then array['undone_at', 'undone_by', 'undone_why'] else '{}'::text[] end;
begin
  if tg_op = 'DELETE' then
    if not exists (select from tenant where id = old.tenant_id) then return old; end if;
    raise exception 'a line of the bank, and what was said of it, is never deleted';
  end if;
  if to_jsonb(new) - v_marks <> to_jsonb(old) - v_marks then raise exception 'a line of the bank, and what was said of it, is never changed'; end if;
  if tg_table_name = 'bank_use' and old.undone_at is not null then raise exception 'that is already undone'; end if;
  return new;
end $$;
drop trigger if exists bank_kept on pii.bank_out;
create trigger bank_kept before update or delete on pii.bank_out for each row execute function internal.bank_kept();
drop trigger if exists bank_kept on pii.bank_use;
create trigger bank_kept before update or delete on pii.bank_use for each row execute function internal.bank_kept();

-- a paid bill stays paid and is never cancelled, but for what a bank line did that has since been undone: a bill it made is cancelled, one it marked paid is open again
create or replace function internal.finance_bill_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_marks text[] := array['paid_on', 'paid_ref', 'paid_by', 'tds_amount', 'cancelled_at', 'cancelled_by', 'cancelled_why', 'updated_at'];
begin
  if tg_op = 'DELETE' then
    if not exists (select from tenant where id = old.tenant_id) then return old; end if;
    raise exception 'a bill is never deleted: cancel it, saying why';
  end if;
  if to_jsonb(new) - v_marks <> to_jsonb(old) - v_marks then raise exception 'a bill is never changed: cancel it, saying why, and enter it again'; end if;
  if old.cancelled_at is not null then raise exception 'that bill is cancelled'; end if;
  if old.paid_on is not null and new.cancelled_at is not null and (not old.from_bank or exists (select from pii.bank_use u where u.bill_id = old.id and u.undone_at is null)) then
    raise exception 'that bill is already paid: it can no longer be cancelled';
  end if;
  if old.paid_on is not null and (new.paid_on, new.paid_ref, new.paid_by, new.tds_amount) is distinct from (old.paid_on, old.paid_ref, old.paid_by, old.tds_amount)
     and not (new.paid_on is null and exists (select from pii.bank_use u where u.bill_id = old.id and u.undone_at is not null and u.paid_here)
              and not exists (select from pii.bank_use u where u.bill_id = old.id and u.undone_at is null)) then
    raise exception 'that bill is already paid';
  end if;
  return new;
end $$;

-- the accounts a statement can be of: whoever may upload one picks from these
create or replace function public.fee_bank_accounts() returns table (id uuid, name text, last4 text)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.name, a.last4 from pii.bank_account a where a.tenant_id = public.my_tenant() and public.my_reach('staff') = 'all' order by a.created_at, a.id
$$;

create or replace function public.finance_bank_account_save(p_id uuid, p_name text, p_last4 text, p_entity uuid, p_why text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); a pii.bank_account; v uuid;
begin
  if btrim(coalesce(p_name, '')) = '' or length(btrim(p_name)) > 60 then raise exception 'give the account a short name, such as ICICI school account'; end if;
  if coalesce(p_last4, '') !~ '^[0-9]{4}$' then raise exception 'write the last four digits of the account number'; end if;
  if p_entity is null or not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the company whose account it is'; end if;
  if exists (select from pii.bank_account where tenant_id = v_tenant and last4 = p_last4 and id is distinct from p_id) then raise exception 'an account ending in those digits is already on the list'; end if;
  if p_id is null then
    insert into pii.bank_account (tenant_id, name, last4, entity_id) values (v_tenant, btrim(p_name), p_last4, p_entity) returning id into v;
  else
    select * into a from pii.bank_account where id = p_id and tenant_id = v_tenant for update;
    if not found then raise exception 'that account was not found'; end if;
    if (a.last4, a.entity_id) is distinct from (p_last4, p_entity) and exists (select from fee_bank_statement s where s.account_id = p_id) then
      raise exception 'this account already has statements: only its name can change';
    end if;
    update pii.bank_account set name = btrim(p_name), last4 = p_last4, entity_id = p_entity where id = p_id returning id into v;
  end if;
  insert into change_log (tenant_id, table_name, row_id, op, before, after, staff_id, origin, reason)
  values (v_tenant, 'bank_account', v::text, case when p_id is null then 'insert' else 'update' end, case when a.id is not null then jsonb_build_object('name', a.name, 'entity_id', a.entity_id) end,
          jsonb_build_object('name', btrim(p_name), 'entity_id', p_entity), v_me, 'staff:' || v_me, nullif(btrim(coalesce(p_why, '')), ''));
  return v;
end $$;

-- the founders' page: each account against the bank's own balance, what is left to explain, and what each line can be
create or replace function public.finance_bank_get() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant();
begin
  perform internal.finance_founder();
  return jsonb_build_object(
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'last4', a.last4, 'entity_id', a.entity_id, 'entity', n.name, 'from', s.from_on, 'to', z.to_on, 'opens', s.opens, 'closes', z.closes,
               'came_in', i.total, 'went_out', o.total, 'missing', z.closes - s.opens - i.total + o.total) order by a.created_at, a.id)
      from pii.bank_account a join pii.legal_entity n on n.id = a.entity_id
      left join lateral (select x.from_on, x.opens from fee_bank_statement x where x.account_id = a.id and x.opens is not null order by x.from_on, x.created_at, x.id limit 1) s on true
      left join lateral (select x.to_on, x.closes from fee_bank_statement x where x.account_id = a.id and x.closes is not null order by x.to_on desc, x.created_at desc, x.id limit 1) z on true
      cross join lateral (select coalesce(sum(l.amount), 0) as total from pii.fee_bank_line l where l.account_id = a.id) i
      cross join lateral (select coalesce(sum(l.amount), 0) as total from pii.bank_out l where l.account_id = a.id) o
      where a.tenant_id = v_tenant), '[]'),
    'out', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'line_on', l.line_on, 'amount', l.amount, 'narration', l.narration, 'reference', l.reference, 'account', a.name, 'guess', g.v) order by l.line_on, l.created_at, l.id)
      from pii.bank_out l join pii.bank_account a on a.id = l.account_id
      -- the last bill of a vendor this line names: a second payment to them starts from it
      left join lateral (
        select jsonb_build_object('vendor', b.vendor, 'kind', b.kind, 'business', b.business, 'campus', b.campus_id) as v from pii.finance_bill b
        where b.tenant_id = v_tenant and b.cancelled_at is null and length(btrim(b.vendor)) >= 4 and strpos(lower(l.narration), lower(btrim(b.vendor))) > 0
        order by length(btrim(b.vendor)) desc, b.created_at desc limit 1) g on true
      where l.tenant_id = v_tenant and not exists (select from pii.bank_use u where u.out_id = l.id and u.undone_at is null)), '[]'),
    -- money in the office said is no fee, and nobody has said what it is
    'in', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'line_on', l.line_on, 'amount', l.amount, 'narration', l.narration, 'reference', l.reference, 'account', a.name, 'note', m.note) order by l.line_on, l.created_at, l.id)
      from pii.fee_bank_line l join fee_bank_match m on m.line_id = l.id and m.payment_id is null left join pii.bank_account a on a.id = l.account_id
      where l.tenant_id = v_tenant and not exists (select from pii.bank_use u where u.in_id = l.id and u.undone_at is null)), '[]'),
    'bills', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'vendor', b.vendor, 'kind', b.kind, 'bill_no', b.bill_no, 'amount', b.amount - b.tds_amount, 'paid_on', b.paid_on, 'due_on', b.due_on,
               'tds', b.paid_on is null and internal.finance_on(b.entity_id, 'tds', date_trunc('month', internal.school_day(v_tenant, now()))::date)) order by b.vendor, b.due_on, b.id)
      from pii.finance_bill b where b.tenant_id = v_tenant and b.cancelled_at is null and lower(btrim(coalesce(b.paid_ref, ''))) <> 'cash'
        and not exists (select from pii.bank_use u where u.bill_id = b.id and u.undone_at is null)), '[]'),
    'pay', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'who', s.name, 'month', to_char(p.month, 'YYYY-MM'), 'entity', n.name, 'amount', p.net) order by p.month, n.name, s.name, p.id)
      from pii.payslip p join pii.legal_entity n on n.id = p.entity_id left join pii.staff s on s.staff_id = p.staff_id
      where p.tenant_id = v_tenant and p.closed_at is not null and p.net > 0 and not exists (select from pii.bank_use u where u.payslip_id = p.id and u.undone_at is null)), '[]'),
    'kinds', coalesce((select value from config where tenant_id = v_tenant and key = 'finance.bank_kinds'), '[]'),
    'heads', coalesce((select jsonb_agg(h.name order by h.ord, h.nth) from internal.finance_heads(v_tenant) h where h.list = 'kinds'), '[]'),
    'done_n', (select count(distinct coalesce(u.out_id, u.in_id)) from pii.bank_use u where u.tenant_id = v_tenant and u.undone_at is null),
    'done', coalesce((
      select jsonb_agg(to_jsonb(x) - 'at' order by x.at desc, x.id) from (
        select coalesce(u.out_id, u.in_id) as id, case when u.out_id is null then 'in' else 'out' end as way, coalesce(o.line_on, i.line_on) as line_on, coalesce(o.amount, i.amount) as amount,
               coalesce(o.narration, i.narration) as narration, min(p.name) as who, max(u.created_at) as at,
               string_agg(distinct case when u.bill_id is not null then b.vendor || ', ' || b.kind when u.payslip_id is not null then 'Salaries of ' || to_char(q.month, 'FMMon YYYY')
                          else coalesce(k.name, u.kind) end || coalesce(': ' || u.note, ''), '; ') as was
        from pii.bank_use u left join pii.bank_out o on o.id = u.out_id left join pii.fee_bank_line i on i.id = u.in_id left join pii.finance_bill b on b.id = u.bill_id
        left join pii.payslip q on q.id = u.payslip_id left join pii.staff p on p.staff_id = u.said_by
        left join lateral (select e.v ->> 'name' as name from config c cross join lateral jsonb_array_elements(c.value) e(v) where c.tenant_id = v_tenant and c.key = 'finance.bank_kinds' and e.v ->> 'code' = u.kind) k on true
        where u.tenant_id = v_tenant and u.undone_at is null
        group by 1, 2, 3, 4, 5 order by max(u.created_at) desc, 1 limit 50) x), '[]'));
end $$;

-- the line a founder is about to explain, held for this write; refused once it is explained
create or replace function internal.bank_out_open(p_out uuid) returns pii.bank_out
language plpgsql security definer set search_path = public, pg_temp as $$
declare l pii.bank_out;
begin
  select * into l from pii.bank_out where id = p_out and tenant_id = public.my_tenant() for update;
  if not found then raise exception 'that bank line was not found'; end if;
  if exists (select from pii.bank_use where out_id = p_out and undone_at is null) then raise exception 'that bank line is already explained'; end if;
  return l;
end $$;

-- money out that paid bills or salaries already entered: together they are the line, to the paisa
create or replace function public.finance_bank_settle(p_out uuid, p_bills uuid[], p_pay uuid[], p_tds numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); l pii.bank_out; b pii.finance_bill; q pii.payslip; v_sum numeric := 0; v_n int := 0; v_tds numeric := coalesce(p_tds, 0);
  v_bills uuid[] := coalesce(p_bills, '{}'); v_pay uuid[] := coalesce(p_pay, '{}');
begin
  l := internal.bank_out_open(p_out);
  if cardinality(v_bills) + cardinality(v_pay) = 0 then raise exception 'choose the bill or the salaries it paid'; end if;
  if v_tds <> 0 and (cardinality(v_bills) <> 1 or cardinality(v_pay) > 0) then raise exception 'say the tax kept back for one bill at a time'; end if;
  if v_tds < 0 or v_tds = 'NaN' or v_tds > 0.2 * (select amount from pii.finance_bill where id = v_bills[1]) then
    raise exception 'the payment is short of the bill by more than any tax kept back: it is another bill''s, or enter the parts as bills of their own';
  end if;
  for b in select * from pii.finance_bill where id = any (v_bills) and tenant_id = v_tenant and cancelled_at is null order by id for update loop
    if exists (select from pii.bank_use where bill_id = b.id and undone_at is null) then raise exception 'the bill of % is already found in the bank', b.vendor; end if;
    if b.paid_on is null then
      perform public.finance_bill_pay(b.id, l.line_on, coalesce(nullif(btrim(l.reference), ''), 'Bank, ' || to_char(l.line_on, 'DD Mon YYYY')), v_tds);
      b.tds_amount := v_tds;
    elsif v_tds <> 0 then raise exception 'that bill is already marked paid: its tax is not changed here';
    end if;
    insert into pii.bank_use (tenant_id, out_id, amount, bill_id, paid_here, said_by) values (v_tenant, p_out, b.amount - b.tds_amount, b.id, b.paid_on is null, v_me);
    v_sum := v_sum + b.amount - b.tds_amount; v_n := v_n + 1;
  end loop;
  for q in select * from pii.payslip where id = any (v_pay) and tenant_id = v_tenant and closed_at is not null and net > 0 order by id for update loop
    if exists (select from pii.bank_use where payslip_id = q.id and undone_at is null) then raise exception 'one of those salaries is already found in the bank'; end if;
    insert into pii.bank_use (tenant_id, out_id, amount, payslip_id, said_by) values (v_tenant, p_out, q.net, q.id, v_me);
    v_sum := v_sum + q.net; v_n := v_n + 1;
  end loop;
  if v_n <> cardinality(v_bills) + cardinality(v_pay) then raise exception 'one of those is no longer there: open the page again'; end if;
  if v_sum <> l.amount then raise exception 'those add up to %, and the bank paid %', v_sum, l.amount; end if;
end $$;

-- money out nobody entered a bill for: the bill is made and paid by this line, borne by the company whose account paid
create or replace function public.finance_bank_spend(p_out uuid, p_vendor text, p_kind text, p_month date, p_business text, p_campus uuid, p_gst numeric, p_note text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); l pii.bank_out; v uuid; v_ref text;
begin
  l := internal.bank_out_open(p_out);
  if btrim(coalesce(p_vendor, '')) = '' or length(btrim(p_vendor)) > 120 then raise exception 'say who was paid'; end if;
  if not exists (select from internal.finance_heads(v_tenant) h where h.list = 'kinds' and h.name = p_kind) then raise exception 'choose what it was for'; end if;
  if coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'choose the business it was for'; end if;
  if p_campus is not null and not exists (select from campus where id = p_campus and tenant_id = v_tenant) then raise exception 'choose the campus'; end if;
  if coalesce(p_gst, 0) < 0 or p_gst = 'NaN' or coalesce(p_gst, 0) >= l.amount then raise exception 'the GST in it is less than its total'; end if;
  -- the line's own number stands for a bill's: two payments of one amount to one vendor are two
  v_ref := coalesce(nullif(btrim(l.reference), ''), 'Bank, ' || to_char(l.line_on, 'DD Mon YYYY'));
  insert into pii.finance_bill (tenant_id, vendor, kind, bill_no, billed_on, due_on, for_month, amount, gst_amount, business, campus_id, entity_id, note, entered_by, paid_on, paid_ref, paid_by, from_bank)
  select v_tenant, btrim(p_vendor), p_kind, 'BANK-' || upper(left(l.id::text, 8)), l.line_on, l.line_on, date_trunc('month', coalesce(p_month, l.line_on))::date, l.amount, coalesce(p_gst, 0), p_business, p_campus,
         a.entity_id, nullif(btrim(coalesce(p_note, '')), ''), v_me, l.line_on, v_ref, v_me, true
  from pii.bank_account a where a.id = l.account_id returning id into v;
  insert into pii.bank_use (tenant_id, out_id, amount, bill_id, said_by) values (v_tenant, p_out, l.amount, v, v_me);
  return v;
end $$;

-- a line that is no fee, bill or salary: one of the setting's kinds. Money in goes off the office's list with it.
create or replace function public.finance_bank_kind(p_way text, p_line uuid, p_kind text, p_business text, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); k jsonb; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_amount numeric; v_account uuid; m fee_bank_match;
begin
  select e.v into k from config c cross join lateral jsonb_array_elements(c.value) e(v) where c.tenant_id = v_tenant and c.key = 'finance.bank_kinds' and e.v ->> 'code' = p_kind and e.v ->> 'way' = p_way;
  if k is null then raise exception 'choose what the line was'; end if;
  if (k ->> 'income')::boolean and coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport') then raise exception 'choose the business that earned it'; end if;
  if p_way = 'out' then
    insert into pii.bank_use (tenant_id, out_id, amount, kind, note, said_by) select v_tenant, l.id, l.amount, p_kind, v_note, v_me from internal.bank_out_open(p_line) l;
    return;
  end if;
  select amount, account_id into v_amount, v_account from pii.fee_bank_line where id = p_line and tenant_id = v_tenant for update;
  if not found then raise exception 'that bank line was not found'; end if;
  if v_account is null then raise exception 'that line is of no account yet: upload the account''s statement first'; end if;
  if exists (select from pii.bank_use where in_id = p_line and undone_at is null) then raise exception 'that bank line is already explained'; end if;
  select * into m from fee_bank_match where line_id = p_line;
  if m.payment_id is not null then raise exception 'that bank line is a fee already recorded'; end if;
  if m.id is null then
    insert into fee_bank_match (tenant_id, line_id, note, matched_by) select v_tenant, p_line, k ->> 'name', coalesce((select p.email from pii.staff p where p.staff_id = v_me), 'founder');
  end if;
  insert into pii.bank_use (tenant_id, in_id, amount, kind, business, note, said_by) values (v_tenant, p_line, v_amount, p_kind, case when (k ->> 'income')::boolean then p_business end, v_note, v_me);
end $$;

-- said wrongly: the line is open again, a bill it made is cancelled, a bill it marked paid is open again. A bill already marked paid by hand stays so.
create or replace function public.finance_bank_undo(p_way text, p_line uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_why text := btrim(coalesce(p_why, '')); v_bills uuid[]; v_open uuid[]; v_n int;
begin
  if v_why = '' then raise exception 'say why it is undone'; end if;
  with u as (
    update pii.bank_use set undone_at = now(), undone_by = v_me, undone_why = v_why
    where tenant_id = v_tenant and undone_at is null and case p_way when 'out' then out_id = p_line when 'in' then in_id = p_line else false end returning bill_id, paid_here
  ) select count(*), array_agg(bill_id) filter (where bill_id is not null), array_agg(bill_id) filter (where paid_here) into v_n, v_bills, v_open from u;
  if v_n = 0 then raise exception 'that bank line is not explained yet'; end if;
  update pii.finance_bill set cancelled_at = now(), cancelled_by = v_me, cancelled_why = 'Undone in the bank: ' || v_why where id = any (v_bills) and from_bank;
  update pii.finance_bill set paid_on = null, paid_ref = null, paid_by = null, tds_amount = 0 where id = any (v_open);
end $$;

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
      from pii.bank_use u join pii.fee_bank_line b on b.id = u.in_id where l.source = 'bank' and u.id = l.source_id) d on true
    where l.head = p_head and l.amount <> 0 and (p_entity is null or l.entity_id = p_entity)), '[]');
end $$;

revoke all on function internal.bank_kept(), internal.bank_out_open(uuid), internal.finance_lines(uuid, date, date), public.fee_bank_accounts(), public.finance_bank_account_save(uuid, text, text, uuid, text),
  public.finance_bank_get(), public.finance_bank_settle(uuid, uuid[], uuid[], numeric), public.finance_bank_spend(uuid, text, text, date, text, uuid, numeric, text),
  public.finance_bank_kind(text, uuid, text, text, text), public.finance_bank_undo(text, uuid, text) from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.bank_account, pii.bank_out, pii.bank_use from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_engine') then
    -- the engine reads a statement into the lines; it says nothing of what they were
    grant select on pii.bank_account to app_engine;
    grant select, insert on pii.bank_out to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.fee_bank_accounts(), public.finance_bank_account_save(uuid, text, text, uuid, text), public.finance_bank_get(), public.finance_bank_settle(uuid, uuid[], uuid[], numeric),
      public.finance_bank_spend(uuid, text, text, date, text, uuid, numeric, text), public.finance_bank_kind(text, uuid, text, text, text), public.finance_bank_undo(text, uuid, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'bank_account', null, null, null, 'school_wide', 'the school''s bank accounts; only through the finance doors (owners)'),
  ('pii', 'bank_out', null, null, null, 'school_wide', 'money paid out of the bank, salaries among it; only through the finance doors (owners)'),
  ('pii', 'bank_use', null, null, null, 'school_wide', 'what each bank line was; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
