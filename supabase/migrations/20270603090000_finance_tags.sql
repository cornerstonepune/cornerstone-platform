-- Every charge and claim says its business, campus and legal entity, and every payment says what it paid for (ADR 0282; Nimish, 22 Dec 2026:
-- "daycare is a separate PnL = kinda a separate business; so all of its receipts, etc. should be considred accorindgly"; "have the entity also as a
-- choice for most items"; "super well wired across fees, daycare , expenses").
--
--   * `pii.finance_tag`: the business, campus and entity of one charge or one claim. The database writes the first as the line is made, from
--     what the line already says (daycare, club, transport, else school); a founder's correction is a new row with a why. The newest is the tag.
--   * `pii.finance_split`: what each payment paid for, charge by charge, kept when the money comes in. A payment's rows always add up to it; the
--     part no charge takes yet has no charge, and is moved, by new rows, when a charge comes. Until now this was worked out again on every read,
--     so nobody could say what a payment had been for.
--
-- `fee_charge`, `fee_payment` and `expense` are not changed, nor is any balance, receipt or page a parent sees: fee_due_steps stays the rule of what
-- a family owes. Both tables are in `pii`, which neither service reads; only an owner's doors do. ADDITIVE ONLY. Written to run twice.

create table if not exists pii.finance_tag (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  charge_id   uuid references fee_charge(id) on delete cascade,
  expense_id  uuid references expense(id) on delete cascade,
  business    text not null check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  campus_id   uuid references campus(id),
  entity_id   uuid references pii.legal_entity(id),
  gst_taxable boolean not null default false,
  why         text check (why is null or btrim(why) <> ''),
  set_by      uuid references staff(id),
  seq         bigint generated always as identity,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (num_nonnulls(charge_id, expense_id) = 1),
  check (set_by is null or why is not null)
);
create index if not exists finance_tag_charge on pii.finance_tag (charge_id, seq desc) where charge_id is not null;
create index if not exists finance_tag_expense on pii.finance_tag (expense_id, seq desc) where expense_id is not null;

create table if not exists pii.finance_split (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  payment_id uuid not null references fee_payment(id) on delete cascade,
  charge_id  uuid references fee_charge(id) on delete cascade,
  amount     numeric(12, 2) not null check (amount <> 0),
  on_date    date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists finance_split_payment on pii.finance_split (payment_id);
create index if not exists finance_split_charge on pii.finance_split (charge_id) where charge_id is not null;
create index if not exists finance_split_day on pii.finance_split (on_date);

-- Added to, never changed; removed only with the charge, payment or claim it is about.
create or replace function internal.finance_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if tg_table_name = 'finance_tag' then
      if (old.charge_id is null or not exists (select from fee_charge where id = old.charge_id))
         and (old.expense_id is null or not exists (select from expense where id = old.expense_id)) then return old; end if;
    elsif not exists (select from fee_payment where id = old.payment_id)
          or (old.charge_id is not null and not exists (select from fee_charge where id = old.charge_id)) then return old; end if;
  end if;
  raise exception '% is added to, never changed', tg_table_name;
end $$;
drop trigger if exists finance_tag_kept on pii.finance_tag;
create trigger finance_tag_kept before update or delete on pii.finance_tag for each row execute function internal.finance_kept();
drop trigger if exists finance_split_kept on pii.finance_split;
create trigger finance_split_kept before update or delete on pii.finance_split for each row execute function internal.finance_kept();

-- ------------------------------------------------------------------ the tags

-- The tag of each charge that has none yet, of these: a reversal takes its charge's tag, so the two always cancel in the same business.
create or replace function internal.finance_tag_charges(p_ids uuid[]) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into pii.finance_tag (tenant_id, charge_id, business, campus_id, entity_id, gst_taxable)
  select c.tenant_id, c.id, coalesce(o.business, k.business), coalesce(o.campus_id, k.campus_id),
         case when o.id is not null then o.entity_id else f.entity_id end,
         case when o.id is not null then o.gst_taxable else coalesce(f.gst_taxable, false) end
  from fee_charge c
  join fee_plan p on p.id = c.plan_id
  left join lateral (select t.* from pii.finance_tag t where t.charge_id = c.reverses order by t.seq desc limit 1) o on true
  left join care_booking b on b.id = c.care_booking_id
  left join club_place cp on cp.id = c.club_place_id
  left join club cl on cl.id = cp.club_id
  left join lateral (select y.campus_id from year_programme y join academic_year a on a.id = y.academic_year_id
                     where y.child_id = c.child_id order by (p.starts_on between a.starts_on and a.ends_on) desc, a.starts_on desc limit 1) yp on true
  cross join lateral (select case when c.service = 'daycare' or c.care_booking_id is not null then 'daycare'
                                  when c.service = 'after_school' or c.club_place_id is not null then 'clubs'
                                  when c.service = 'transport' or c.transport_place_id is not null then 'transport'
                                  else 'school' end as business,
                             coalesce(b.campus_id, cl.campus_id, yp.campus_id) as campus_id) k
  left join pii.finance_business f on f.tenant_id = c.tenant_id and f.code = k.business
  where c.id = any (p_ids) and not exists (select from pii.finance_tag t where t.charge_id = c.id)
  order by c.reverses nulls first, c.created_at
$$;

-- A claim says its campus but not its business: it starts as shared, for a founder to move.
create or replace function internal.finance_tag_expenses(p_ids uuid[]) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into pii.finance_tag (tenant_id, expense_id, business, campus_id, entity_id)
  select e.tenant_id, e.id, 'shared', e.campus_id, f.entity_id
  from expense e left join pii.finance_business f on f.tenant_id = e.tenant_id and f.code = 'shared'
  where e.id = any (p_ids) and not exists (select from pii.finance_tag t where t.expense_id = e.id)
$$;

-- ------------------------------------------------------------------ the split

-- What is owed on each charge of a family: nothing once it is reversed; a benefit comes off its own year's charges, the school's own first
-- (benefits are only on school fees), oldest first, as fee_due_steps takes it.
create or replace function internal.finance_owed(p_family uuid) returns table (charge_id uuid, plan_id uuid, due_on date, made timestamptz, owed numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  with live as (
    select c.* from fee_charge c
    where c.family_id = p_family and c.reverses is null and not exists (select from fee_charge r where r.reverses = c.id)
  ), credit as (
    select l.plan_id, -sum(l.amount) as amount from live l where l.amount < 0 group by l.plan_id
  ), line as (
    select l.*, sum(l.amount) over (partition by l.plan_id order by (l.kind = 'service'), l.due_on, l.created_at, l.id) as upto
    from live l where l.amount > 0
  )
  select c.id, c.plan_id, c.due_on, c.created_at,
         case when l.id is null then 0 else least(l.amount, greatest(0, l.upto - coalesce(k.amount, 0))) end::numeric(12, 2)
  from fee_charge c left join line l on l.id = c.id left join credit k on k.plan_id = c.plan_id
  where c.family_id = p_family and c.amount > 0 and c.reverses is null
$$;

-- Brings a family's splits up to what it owes and has paid now, by adding rows only: a payment reversed gives back what it paid for; a charge that
-- owes less than was put on it gives the rest back, newest payment first; then money with no charge goes to what is owed, oldest payment first,
-- oldest charge first (a payment marked for a year fills that year first). What is already matched and still owed is never moved.
-- A payment's own first split is on its day; a later move is on the day it is made (p_opening: rows that were there before this file, on their day).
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
  for p in select y.id, y.tenant_id, y.plan_id, y.paid_on, sum(s.amount) as free from fee_payment y join pii.finance_split s on s.payment_id = y.id and s.charge_id is null
           where y.family_id = p_family and y.reverses is null and not exists (select from fee_payment r where r.reverses = y.id)
           group by y.id, y.tenant_id, y.plan_id, y.paid_on, y.created_at having sum(s.amount) > 0 order by y.paid_on, y.created_at, y.id loop
    v_left := p.free;
    v_day := case when p_opening or p.id = any (v_fresh) then p.paid_on else v_today end;
    for c in select o.charge_id, o.owed - coalesce((select sum(s.amount) from pii.finance_split s where s.charge_id = o.charge_id), 0) as due
             from internal.finance_owed(p_family) o order by (o.plan_id is not distinct from p.plan_id) desc, o.due_on, o.made, o.charge_id loop
      exit when v_left <= 0;
      continue when c.due <= 0;
      v_take := least(v_left, c.due);
      insert into pii.finance_split (tenant_id, payment_id, charge_id, amount, on_date)
      values (p.tenant_id, p.id, null, -v_take, v_day), (p.tenant_id, p.id, c.charge_id, v_take, v_day);
      v_left := v_left - v_take;
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ as each line is made, whoever makes it

create or replace function internal.finance_line_made() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'expense' then
    perform internal.finance_tag_expenses((select array_agg(id) from made));
    return null;
  end if;
  if tg_table_name = 'fee_charge' then perform internal.finance_tag_charges((select array_agg(id) from made)); end if;
  perform internal.finance_settle(f.family_id) from (select distinct family_id from made order by family_id) f;
  return null;
end $$;
-- A payment takes its family's lock before its receipt's (the name sorts before fee_payment_receipt): a correction reverses and records in one
-- transaction, and two orders of the same two locks would let it and another payment of the family wait for each other for ever.
create or replace function internal.finance_family_first() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('finance_settle:' || new.family_id, 0));
  return new;
end $$;
drop trigger if exists fee_payment_lock on fee_payment;
create trigger fee_payment_lock before insert on fee_payment
  for each row execute function internal.finance_family_first();
drop trigger if exists fee_charge_finance on fee_charge;
create trigger fee_charge_finance after insert on fee_charge referencing new table as made
  for each statement execute function internal.finance_line_made();
drop trigger if exists fee_payment_finance on fee_payment;
create trigger fee_payment_finance after insert on fee_payment referencing new table as made
  for each statement execute function internal.finance_line_made();
drop trigger if exists expense_finance on expense;
create trigger expense_finance after insert on expense referencing new table as made
  for each statement execute function internal.finance_line_made();

-- The first entity a founder gives a business is the entity of its lines that had none; a later change is for lines made from then on.
create or replace function internal.finance_business_first() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into pii.finance_tag (tenant_id, charge_id, expense_id, business, campus_id, entity_id, gst_taxable, why, set_by)
  select t.tenant_id, t.charge_id, t.expense_id, t.business, t.campus_id, new.entity_id, new.gst_taxable, t.why, t.set_by
  from (select distinct on (x.charge_id, x.expense_id) x.* from pii.finance_tag x where x.tenant_id = new.tenant_id
        order by x.charge_id, x.expense_id, x.seq desc) t
  where t.business = new.code and t.entity_id is null;
  return null;
end $$;
drop trigger if exists finance_business_first on pii.finance_business;
create trigger finance_business_first after insert on pii.finance_business
  for each row execute function internal.finance_business_first();

-- ------------------------------------------------------------------ the lines there already

select internal.finance_tag_charges(array(select id from fee_charge where reverses is null));
select internal.finance_tag_charges(array(select id from fee_charge where reverses is not null));
select internal.finance_tag_expenses(array(select id from expense));
select internal.finance_settle(f.family_id, true)
from (select distinct p.family_id from fee_payment p where not exists (select from pii.finance_split s where s.payment_id = p.id)) f;

-- Whether a claim is a cost: not withdrawn or voided, and not sent back (it is filed again as a new claim) unless it was paid all the same.
create or replace function internal.finance_claim_stands(e expense) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select e.status not in ('withdrawn', 'voided') and (e.paid_on is not null or coalesce((
    select a.decision from approval a where a.tenant_id = e.tenant_id and a.kind = 'expense' and a.target = e.id::text
      and a.decision in ('approved', 'sent_back') order by a.seq desc limit 1), '') <> 'sent_back')
$$;

-- ------------------------------------------------------------------ the founders' doors

-- A month by business, campus and entity: what fell due, what came in for it, and what staff claimed. Money that came in for no charge yet is a row
-- of its own (business null); an opening balance (`brought_forward`) is never money that came in.
create or replace function public.finance_books_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_from date; v_to date;
begin
  perform internal.finance_founder();
  v_from := date_trunc('month', coalesce(p_month, internal.school_day(v_tenant, now())))::date;
  v_to := (v_from + interval '1 month')::date;
  return jsonb_build_object('month', to_char(v_from, 'YYYY-MM'), 'rows', coalesce((
    with tag as (
      select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t where t.tenant_id = v_tenant order by t.charge_id, t.expense_id, t.seq desc
    ), line as (
      select t.business, t.campus_id, t.entity_id, c.amount as due, 0::numeric as received, 0::numeric as claimed
      from fee_charge c join tag t on t.charge_id = c.id where c.tenant_id = v_tenant and c.due_on >= v_from and c.due_on < v_to
      union all
      select t.business, t.campus_id, t.entity_id, 0, s.amount, 0
      from pii.finance_split s join fee_payment p on p.id = s.payment_id left join tag t on t.charge_id = s.charge_id
      where s.tenant_id = v_tenant and s.on_date >= v_from and s.on_date < v_to and p.route <> 'brought_forward'
      union all
      select t.business, t.campus_id, t.entity_id, 0, 0, e.amount
      from expense e join tag t on t.expense_id = e.id
      where e.tenant_id = v_tenant and internal.finance_claim_stands(e) and e.spent_on >= v_from and e.spent_on < v_to
    ), total as (
      select business, campus_id, entity_id, sum(due) as due, sum(received) as received, sum(claimed) as claimed
      from line group by business, campus_id, entity_id
      having sum(due) <> 0 or sum(received) <> 0 or sum(claimed) <> 0
    )
    select jsonb_agg(jsonb_build_object('business', x.business, 'campus', k.name, 'entity', n.name, 'due', x.due, 'received', x.received, 'claimed', x.claimed)
                     order by array_position(array['school', 'daycare', 'clubs', 'transport', 'shared'], x.business), k.name, n.name)
    from total x left join campus k on k.id = x.campus_id left join pii.legal_entity n on n.id = x.entity_id), '[]'));
end $$;

-- The charges and claims of a month in one business (null: every one), newest first, to check and to move: at most 500.
create or replace function public.finance_lines_get(p_month date, p_business text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_from date; v_to date;
begin
  perform internal.finance_founder();
  v_from := date_trunc('month', coalesce(p_month, internal.school_day(v_tenant, now())))::date;
  v_to := (v_from + interval '1 month')::date;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.day desc, q.id) from (
    select w.*, t.business, t.campus_id, k.name as campus, t.entity_id, n.name as entity, t.gst_taxable, t.why
    from (
      select c.id, 'charge' as source, c.due_on as day, c.label as words, c.amount, c.family_id,
             coalesce((select sum(s.amount) from pii.finance_split s where s.charge_id = c.id), 0) as paid
      from fee_charge c where c.tenant_id = v_tenant and c.due_on >= v_from and c.due_on < v_to
        and c.reverses is null and not exists (select from fee_charge r where r.reverses = c.id)
      union all
      select e.id, 'claim', e.spent_on, e.vendor || ' · ' || e.category, e.amount, null, case when e.paid_on is not null then e.amount else 0 end
      from expense e where e.tenant_id = v_tenant and e.spent_on >= v_from and e.spent_on < v_to and internal.finance_claim_stands(e)
    ) w
    join lateral (select x.* from pii.finance_tag x
                  where (w.source = 'charge' and x.charge_id = w.id) or (w.source = 'claim' and x.expense_id = w.id) order by x.seq desc limit 1) t on true
    left join campus k on k.id = t.campus_id left join pii.legal_entity n on n.id = t.entity_id
    where p_business is null or t.business = p_business
    order by w.day desc, w.id limit 500) q), '[]');
end $$;

-- A founder moves one charge or claim to another business, campus or entity, saying why. A reversed charge or a reversal is not moved.
create or replace function public.finance_tag_set(p_source text, p_id uuid, p_business text, p_campus uuid, p_entity uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_was pii.finance_tag;
begin
  if btrim(coalesce(p_why, '')) = '' then raise exception 'say why: the contract, bill or bank account it follows'; end if;
  if coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'that is not one of the school''s businesses'; end if;
  if p_campus is not null and not exists (select from campus where id = p_campus and tenant_id = v_tenant) then raise exception 'choose the campus'; end if;
  if p_entity is not null and not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity'; end if;
  if p_source = 'charge' then
    perform from fee_charge c where c.id = p_id and c.tenant_id = v_tenant and c.reverses is null
      and not exists (select from fee_charge r where r.reverses = c.id) for update;
    if not found then raise exception 'that charge was not found, or it has been reversed'; end if;
    select * into v_was from pii.finance_tag where charge_id = p_id order by seq desc limit 1;
  elsif p_source = 'claim' then
    perform from expense e where e.id = p_id and e.tenant_id = v_tenant for update;
    if not found then raise exception 'that claim was not found'; end if;
    select * into v_was from pii.finance_tag where expense_id = p_id order by seq desc limit 1;
  else
    raise exception 'that is not a charge or a claim';
  end if;
  if (v_was.business, v_was.campus_id, v_was.entity_id) is not distinct from (p_business, p_campus, p_entity) then return; end if;
  insert into pii.finance_tag (tenant_id, charge_id, expense_id, business, campus_id, entity_id, gst_taxable, why, set_by)
  values (v_tenant, case when p_source = 'charge' then p_id end, case when p_source = 'claim' then p_id end, p_business, p_campus, p_entity,
          case when v_was.business = p_business then v_was.gst_taxable
               else coalesce((select gst_taxable from pii.finance_business where tenant_id = v_tenant and code = p_business), false) end, btrim(p_why), v_me);
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.finance_kept(), internal.finance_tag_charges(uuid[]), internal.finance_tag_expenses(uuid[]), internal.finance_owed(uuid),
  internal.finance_settle(uuid, boolean), internal.finance_line_made(), internal.finance_family_first(), internal.finance_business_first(), internal.finance_claim_stands(expense), public.finance_books_get(date),
  public.finance_lines_get(date, text), public.finance_tag_set(text, uuid, text, uuid, uuid, text) from public;
revoke all on pii.finance_tag, pii.finance_split from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('revoke all on pii.finance_tag, pii.finance_split from %I', r);
    end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_books_get(date), public.finance_lines_get(date, text), public.finance_tag_set(text, uuid, text, uuid, uuid, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'finance_tag', null, null, null, 'school_wide', 'the business, campus and entity of a charge or claim; only through the finance doors (owners)'),
  ('pii', 'finance_split', null, null, null, 'school_wide', 'what each payment paid for, charge by charge; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
