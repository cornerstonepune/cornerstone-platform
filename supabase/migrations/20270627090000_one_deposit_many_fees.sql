-- ADR 0312: one line of the bank can be several fees. A parent who pays two children's families, or two instalments, in one transfer makes one bank line and
-- several payments; together they are the line, to the paisa. A line set aside as no fee can become one, unless a founder's word on it still stands.
--
-- A match whose payment was reversed no longer counts: the line waits again, for what replaces it. A match says so in its note when the line had been set
-- aside, so a page left open, or the machine, never overrules the person who set it aside.
--
-- No row is changed. Written to run twice.

alter table fee_bank_match drop constraint if exists fee_bank_match_line_id_key;
create unique index if not exists fee_bank_match_once on fee_bank_match (line_id, payment_id) nulls not distinct;

-- a payment: a standing transfer or cheque, no larger than the line (that they add up to it is asked of all of them together, below)
create or replace function internal.fee_bank_match_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_amount numeric; v_tenant uuid;
begin
  -- one match of a line at a time, so two people cannot each add half
  select amount, tenant_id into v_amount, v_tenant from pii.fee_bank_line where id = new.line_id for update;
  if new.payment_id is null then
    -- said already, as unique_violation: the page answers "already done"
    if exists (select from fee_bank_match m where m.line_id = new.line_id and (m.payment_id is null or not exists (select from fee_payment r where r.reverses = m.payment_id))) then raise unique_violation using message = 'that bank line is already matched or set aside'; end if;
    return new;
  end if;
  if btrim(coalesce(new.note, '')) = '' and exists (select from fee_bank_match where line_id = new.line_id and payment_id is null) then
    raise unique_violation using message = 'that bank line is set aside';
  end if;
  if exists (select from pii.bank_use where in_id = new.line_id and undone_at is null) then raise exception 'a founder has said this line is no fee: undo that first'; end if;
  if not exists (
    select 1 from fee_payment p
    where p.id = new.payment_id and p.reverses is null and p.part_of is null and p.route in ('transfer', 'cheque') and fee_transfer_amount(p.id) <= v_amount
      and p.tenant_id = v_tenant
      and not exists (select 1 from fee_payment r where r.reverses = p.id)
  ) then
    raise exception 'a bank line matches standing payments that add up to it, by transfer or cheque';
  end if;
  return new;
end $$;

create or replace function internal.fee_bank_match_adds_up() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- what stood before was the whole line already
  if exists (
    select from (select distinct n.line_id from made n where n.payment_id is not null) x join pii.fee_bank_line l on l.id = x.line_id
    where l.amount = (select sum(fee_transfer_amount(m.payment_id)) from fee_bank_match m where m.line_id = l.id and m.id not in (select id from made) and m.payment_id is not null and not exists (select from fee_payment r where r.reverses = m.payment_id))
  ) then
    raise unique_violation using message = 'that bank line is already matched';
  end if;
  if exists (
    select from (select distinct n.line_id from made n where n.payment_id is not null) x join pii.fee_bank_line l on l.id = x.line_id
    where l.amount <> (select sum(fee_transfer_amount(m.payment_id)) from fee_bank_match m where m.line_id = l.id and m.payment_id is not null and not exists (select from fee_payment r where r.reverses = m.payment_id))
  ) then raise exception 'a bank line matches standing payments that add up to it, by transfer or cheque'; end if;
  return null;
end $$;
drop trigger if exists fee_bank_match_adds_up on fee_bank_match;
create trigger fee_bank_match_adds_up after insert on fee_bank_match referencing new table as made for each statement execute function internal.fee_bank_match_adds_up();
revoke all on function internal.fee_bank_match_adds_up() from public;

-- the founders' page (ADR 0310), without a line that became a fee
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
      from pii.fee_bank_line l join fee_bank_match m on m.line_id = l.id and m.payment_id is null and not exists (select from fee_bank_match f where f.line_id = l.id and f.payment_id is not null and not exists (select from fee_payment r where r.reverses = f.payment_id)) left join pii.bank_account a on a.id = l.account_id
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

-- `finance_bank_kind` (ADR 0310): a line that became a fee is one, whatever was said before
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
  select * into m from fee_bank_match where line_id = p_line and (payment_id is null or not exists (select from fee_payment r where r.reverses = payment_id)) order by payment_id nulls last limit 1;
  if m.payment_id is not null then raise exception 'that bank line is a fee already recorded'; end if;
  if m.id is null then
    insert into fee_bank_match (tenant_id, line_id, note, matched_by) select v_tenant, p_line, k ->> 'name', coalesce((select p.email from pii.staff p where p.staff_id = v_me), 'founder');
  end if;
  insert into pii.bank_use (tenant_id, in_id, amount, kind, business, note, said_by) values (v_tenant, p_line, v_amount, p_kind, case when (k ->> 'income')::boolean then p_business end, v_note, v_me);
end $$;
