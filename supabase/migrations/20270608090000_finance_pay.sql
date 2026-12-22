-- Salaries and the monthly pay run (ADR 0286; Nimish, 22 Dec 2026: "a proper salary table ... and then each month there will be a compensation of
-- salary + reibursement from the expenses module"; "ensure that all of this is super well wired across fees, daycare , expenses etc.").
--
--   * `pii.salary`: what a member of staff is paid a month, from a month, by which business, campus and legal entity. A raise is a new row.
--   * `pii.payslip`: one person's pay for one month: the salary, days not paid, anything extra, what is kept back, and the approved claims paid with
--     it. Open while the founder checks it; closed when it is paid, and then never changed.
--
-- What is kept back (PF, ESI, PT, LWF, TDS) can be entered only while that switch is on for the entity (ADR 0281); no rate is worked out here.
-- Only an owner's doors read or write either; nothing of them goes to change_log, which both services read. ADDITIVE ONLY. Written to run twice.

create table if not exists pii.salary (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  staff_id   uuid not null references staff(id) on delete cascade,
  from_month date not null check (from_month = date_trunc('month', from_month)::date),
  monthly    numeric(12, 2) not null check (monthly >= 0 and monthly <> 'NaN'),
  business   text not null check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  campus_id  uuid references campus(id),
  entity_id  uuid not null references pii.legal_entity(id),
  why        text not null check (btrim(why) <> '' and length(why) <= 200),
  set_by     uuid not null references staff(id),
  seq        bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists salary_of on pii.salary (staff_id, from_month desc, seq desc);

create table if not exists pii.payslip (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenant(id) on delete cascade,
  staff_id     uuid not null references staff(id) on delete cascade,
  month        date not null check (month = date_trunc('month', month)::date),
  entity_id    uuid not null references pii.legal_entity(id),
  business     text not null check (business in ('school', 'daycare', 'clubs', 'transport', 'shared')),
  campus_id    uuid references campus(id),
  monthly      numeric(12, 2) not null check (monthly > 0),
  days         integer not null check (days between 28 and 31),
  unpaid_days  numeric(4, 1) not null default 0 check (unpaid_days >= 0 and unpaid_days <= days),
  extra        numeric(12, 2) not null default 0,
  extra_why    text check (extra_why is null or (btrim(extra_why) <> '' and length(extra_why) <= 200)),
  pf           numeric(12, 2) not null default 0 check (pf >= 0),
  esi          numeric(12, 2) not null default 0 check (esi >= 0),
  pt           numeric(12, 2) not null default 0 check (pt >= 0),
  lwf          numeric(12, 2) not null default 0 check (lwf >= 0),
  tds          numeric(12, 2) not null default 0 check (tds >= 0),
  employer_pf  numeric(12, 2) not null default 0 check (employer_pf >= 0),
  employer_esi numeric(12, 2) not null default 0 check (employer_esi >= 0),
  employer_lwf numeric(12, 2) not null default 0 check (employer_lwf >= 0),
  claims       numeric(12, 2) not null default 0 check (claims >= 0),
  claim_ids    uuid[] not null default '{}',
  pay          numeric(12, 2) generated always as (round(monthly * (days - unpaid_days) / days, 2) + extra) stored,
  kept         numeric(12, 2) generated always as (pf + esi + pt + lwf + tds) stored,
  employer     numeric(12, 2) generated always as (employer_pf + employer_esi + employer_lwf) stored,
  net          numeric(12, 2) generated always as (round(monthly * (days - unpaid_days) / days, 2) + extra - pf - esi - pt - lwf - tds + claims) stored,
  paid_on      date,
  paid_ref     text check (paid_ref is null or btrim(paid_ref) <> ''),
  closed_at    timestamptz,
  closed_by    uuid references staff(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (staff_id, month),
  check (extra = 0 or extra_why is not null),
  check (pay >= 0 and pay - kept >= 0),
  check (num_nonnulls(paid_on, paid_ref, closed_at, closed_by) in (0, 4)),
  check (closed_at is not null or (claims = 0 and claim_ids = '{}'))
);
create index if not exists payslip_month on pii.payslip (tenant_id, month);

-- by row, not by statement, as finance_switch (ADR 0281)
drop trigger if exists salary_kept on pii.salary;
create trigger salary_kept before update or delete on pii.salary for each row execute function internal.forbid_change();

create or replace function internal.payslip_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.closed_at is not null then raise exception 'that month''s pay is closed: put a mistake right as an extra line next month'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists payslip_kept on pii.payslip;
create trigger payslip_kept before update or delete on pii.payslip for each row execute function internal.payslip_kept();

-- A paid claim stays as it was paid: not withdrawn, voided or paid again, by any path (the pay run and Money both pay claims now).
create or replace function internal.expense_paid_kept() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'that claim is already paid';
end $$;
drop trigger if exists expense_paid_kept on expense;
create trigger expense_paid_kept before update on expense for each row
  when (old.paid_on is not null and (new.status, new.amount, new.claimant_id, new.paid_on, new.payment_mode, new.payment_ref, new.paid_by)
        is distinct from (old.status, old.amount, old.claimant_id, old.paid_on, old.payment_mode, old.payment_ref, old.paid_by))
  execute function internal.expense_paid_kept();

-- The open payslips of a month as the salary table has them now: one for each person paid that month, none for a person no longer paid; what the
-- founder typed on one stays, and a closed one is never touched. A person moved to another entity starts with nothing kept back.
create or replace function internal.finance_pay_fill(p_tenant uuid, p_month date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- a lower salary under what was typed on an open payslip: said in words, with no figure in it
  if exists (select from pii.payslip p
             join lateral (select s.monthly, s.entity_id from pii.salary s where s.staff_id = p.staff_id and s.from_month <= p_month order by s.from_month desc, s.seq desc limit 1) n on true
             where p.tenant_id = p_tenant and p.month = p_month and p.closed_at is null and n.monthly > 0
               and round(n.monthly * (p.days - p.unpaid_days) / p.days, 2) + p.extra < case when p.entity_id = n.entity_id then p.kept else 0 end) then
    raise exception 'an open payslip of % would fall below zero: change its extra or what is kept back first', to_char(p_month, 'FMMonth YYYY');
  end if;
  with now_paid as (
    select distinct on (s.staff_id) s.* from pii.salary s where s.tenant_id = p_tenant and s.from_month <= p_month order by s.staff_id, s.from_month desc, s.seq desc
  ), gone as (
    delete from pii.payslip p where p.tenant_id = p_tenant and p.month = p_month and p.closed_at is null
      and not exists (select from now_paid n where n.staff_id = p.staff_id and n.monthly > 0)
  )
  insert into pii.payslip as p (tenant_id, staff_id, month, entity_id, business, campus_id, monthly, days)
  select p_tenant, n.staff_id, p_month, n.entity_id, n.business, n.campus_id, n.monthly, extract(day from p_month + interval '1 month' - interval '1 day')::int
  from now_paid n where n.monthly > 0
  on conflict (staff_id, month) do update set entity_id = excluded.entity_id, business = excluded.business, campus_id = excluded.campus_id, monthly = excluded.monthly,
    pf = case when p.entity_id = excluded.entity_id then p.pf else 0 end, esi = case when p.entity_id = excluded.entity_id then p.esi else 0 end,
    pt = case when p.entity_id = excluded.entity_id then p.pt else 0 end, lwf = case when p.entity_id = excluded.entity_id then p.lwf else 0 end,
    tds = case when p.entity_id = excluded.entity_id then p.tds else 0 end,
    employer_pf = case when p.entity_id = excluded.entity_id then p.employer_pf else 0 end,
    employer_esi = case when p.entity_id = excluded.entity_id then p.employer_esi else 0 end,
    employer_lwf = case when p.entity_id = excluded.entity_id then p.employer_lwf else 0 end
  where p.closed_at is null
    and (p.entity_id, p.business, p.campus_id, p.monthly) is distinct from (excluded.entity_id, excluded.business, excluded.campus_id, excluded.monthly);
end $$;

-- The approved claims a person is still owed: what the next pay to close carries (ADR 0286 point 4).
create or replace function internal.finance_claims_owed(p_staff uuid) returns table (id uuid, amount numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select e.id, e.amount from expense e
  where e.claimant_id = p_staff and e.status = 'submitted' and e.paid_on is null
    and (select a.decision from approval a where a.tenant_id = e.tenant_id and a.kind = 'expense' and a.target = e.id::text
           and a.decision in ('approved', 'sent_back') order by a.seq desc limit 1) = 'approved'
$$;

-- ------------------------------------------------------------------ the founders' doors

-- A month's payslips, everyone's salary as it stands that month with the next change waiting, and which switches are on for each entity. The claims of
-- an open payslip are those owed now, shown on the person's earliest open month only.
create or replace function public.finance_pay_get(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_month date;
begin
  perform internal.finance_founder();
  v_today := coalesce(internal.school_day(v_tenant, now()), current_date);
  v_month := date_trunc('month', coalesce(p_month, v_today))::date;
  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'), 'today', v_today,
    'on', coalesce((select jsonb_object_agg(e.id, (select coalesce(jsonb_agg(i.item order by i.ord), '[]')
                      from unnest(array['pf', 'esi', 'pt', 'lwf', 'tds']) with ordinality i(item, ord) where internal.finance_on(e.id, i.item, v_month)))
                    from pii.legal_entity e where e.tenant_id = v_tenant), '{}'),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('staff_id', s.id, 'name', p.name, 'role', regexp_replace(r.label, ' \(.*\)$', ''), 'active', s.active, 'monthly', n.monthly, 'since', to_char(n.from_month, 'YYYY-MM'),
                         'business', n.business, 'campus_id', coalesce(n.campus_id, case when n.id is null then s.campus_id end), 'entity_id', n.entity_id, 'entity', e.name, 'why', n.why,
                         'next_monthly', x.monthly, 'next_from', to_char(x.from_month, 'YYYY-MM')) order by p.name, s.id)
                       from staff s join pii.staff p on p.staff_id = s.id left join role r on r.tenant_id = s.tenant_id and r.code = s.role_code
                       left join lateral (select * from pii.salary y where y.staff_id = s.id and y.from_month <= v_month order by y.from_month desc, y.seq desc limit 1) n on true
                       left join lateral (select * from pii.salary y where y.staff_id = s.id and y.from_month > v_month order by y.from_month, y.seq desc limit 1) x on true
                       left join pii.legal_entity e on e.id = n.entity_id
                       where s.tenant_id = v_tenant and (s.active or n.monthly > 0)), '[]'),
    'slips', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'staff_id', q.staff_id, 'name', p.name, 'active', s.active, 'role', regexp_replace(r.label, ' \(.*\)$', ''), 'entity_id', q.entity_id, 'entity', e.name,
                         'business', q.business, 'campus', k.name, 'monthly', q.monthly, 'days', q.days, 'unpaid_days', q.unpaid_days, 'extra', q.extra, 'extra_why', q.extra_why,
                         'pf', q.pf, 'esi', q.esi, 'pt', q.pt, 'lwf', q.lwf, 'tds', q.tds, 'employer_pf', q.employer_pf, 'employer_esi', q.employer_esi, 'employer_lwf', q.employer_lwf,
                         'pay', q.pay, 'kept', q.kept, 'employer', q.employer, 'claims', q.claims + o.owed, 'net', q.net + o.owed, 'closed', q.closed_at is not null,
                         'paid_on', q.paid_on, 'paid_ref', q.paid_ref) order by e.created_at, e.name, p.name, q.id)
                       from pii.payslip q join pii.staff p on p.staff_id = q.staff_id join staff s on s.id = q.staff_id join pii.legal_entity e on e.id = q.entity_id
                       left join role r on r.tenant_id = s.tenant_id and r.code = s.role_code left join campus k on k.id = q.campus_id
                       cross join lateral (select case when q.closed_at is null and not exists (select from pii.payslip b where b.staff_id = q.staff_id and b.month < q.month and b.closed_at is null)
                                                       then coalesce((select sum(c.amount) from internal.finance_claims_owed(q.staff_id) c), 0) else 0 end as owed) o
                       where q.tenant_id = v_tenant and q.month = v_month), '[]'));
end $$;

-- What a person is paid from a month: a first salary, a raise, a move to another business or entity, or 0 when they stop. Open payslips follow it. A month
-- whose pay is closed for the person is past.
create or replace function public.finance_salary_set(p_staff uuid, p_from date, p_monthly numeric, p_business text, p_campus uuid, p_entity uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_from date := date_trunc('month', p_from)::date; m date;
begin
  if not exists (select from staff where id = p_staff and tenant_id = v_tenant) then raise exception 'that member of staff was not found'; end if;
  if v_from is null then raise exception 'choose the month it starts'; end if;
  if p_monthly is null or p_monthly < 0 or p_monthly = 'NaN' then raise exception 'say the salary a month, or 0 when it stops'; end if;
  if coalesce(p_business, '') not in ('school', 'daycare', 'clubs', 'transport', 'shared') then raise exception 'that is not one of the school''s businesses'; end if;
  if p_campus is not null and not exists (select from campus where id = p_campus and tenant_id = v_tenant) then raise exception 'choose the campus'; end if;
  if p_entity is null or not exists (select from pii.legal_entity where id = p_entity and tenant_id = v_tenant) then raise exception 'choose the legal entity that employs them'; end if;
  if btrim(coalesce(p_why, '')) = '' then raise exception 'say why: the letter or the review it follows'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_pay:' || v_tenant, 0));
  if exists (select from pii.payslip where staff_id = p_staff and month >= v_from and closed_at is not null) then
    raise exception 'their pay is already closed for that month: choose a later one';
  end if;
  insert into pii.salary (tenant_id, staff_id, from_month, monthly, business, campus_id, entity_id, why, set_by)
  values (v_tenant, p_staff, v_from, p_monthly, p_business, p_campus, p_entity, btrim(p_why), v_me);
  for m in select distinct month from pii.payslip where tenant_id = v_tenant and closed_at is null and month >= v_from loop
    perform internal.finance_pay_fill(v_tenant, m);
  end loop;
end $$;

-- Open a month's pay: a payslip for each person with a salary. Pressed again it only adds and corrects. At most next month ahead.
create or replace function public.finance_pay_start(p_month date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_month date := date_trunc('month', p_month)::date;
begin
  perform internal.finance_founder();
  if v_month is null or v_month > date_trunc('month', coalesce(internal.school_day(v_tenant, now()), current_date)) + interval '1 month' then
    raise exception 'choose this month, next month or one before';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_pay:' || v_tenant, 0));
  perform internal.finance_pay_fill(v_tenant, v_month);
  if not exists (select from pii.payslip where tenant_id = v_tenant and month = v_month) then raise exception 'nobody has a salary in that month yet'; end if;
end $$;

-- A month opened by mistake: its open payslips go, with what was typed on them. A closed one stays.
create or replace function public.finance_pay_drop(p_month date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant();
begin
  perform internal.finance_founder();
  perform pg_advisory_xact_lock(hashtextextended('finance_pay:' || v_tenant, 0));
  delete from pii.payslip where tenant_id = v_tenant and month = date_trunc('month', p_month)::date and closed_at is null;
  if not found then raise exception 'that month has no open payslip'; end if;
end $$;

-- What the founder types on one open payslip: days not paid, an extra (or a correction, below zero) with its why, and what the law keeps back.
create or replace function public.finance_slip_set(p_id uuid, p_unpaid numeric, p_extra numeric, p_extra_why text, p_kept jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); q pii.payslip; k text; v numeric;
begin
  perform internal.finance_founder();
  select * into q from pii.payslip where id = p_id and tenant_id = v_tenant for update;
  if not found then raise exception 'that payslip was not found'; end if;
  if coalesce(p_unpaid, 0) < 0 or coalesce(p_unpaid, 0) > q.days or p_unpaid = 'NaN' then raise exception 'days not paid are between 0 and %', q.days; end if;
  if p_extra = 'NaN' then raise exception 'the extra is an amount'; end if;
  if coalesce(p_extra, 0) <> 0 and btrim(coalesce(p_extra_why, '')) = '' then raise exception 'say what the extra is for'; end if;
  for k in select jsonb_object_keys(coalesce(p_kept, '{}')) loop
    if k not in ('pf', 'esi', 'pt', 'lwf', 'tds', 'employer_pf', 'employer_esi', 'employer_lwf') then raise exception 'that is not something kept back'; end if;
    v := coalesce((p_kept ->> k)::numeric, 0);
    if v < 0 or v = 'NaN' then raise exception 'what is kept back is an amount'; end if;
    if v > 0 and not internal.finance_on(q.entity_id, replace(k, 'employer_', ''), q.month) then
      raise exception '% is off for that entity: turn it on in Finance setup first', upper(replace(k, 'employer_', ''));
    end if;
  end loop;
  if round(q.monthly * (q.days - coalesce(p_unpaid, 0)) / q.days, 2) + coalesce(p_extra, 0)
     < coalesce((select sum((p_kept ->> x)::numeric) from unnest(array['pf', 'esi', 'pt', 'lwf', 'tds']) x), 0) then
    raise exception 'that leaves less than nothing to pay';
  end if;
  update pii.payslip set unpaid_days = coalesce(p_unpaid, 0), extra = coalesce(p_extra, 0), extra_why = case when coalesce(p_extra, 0) <> 0 then btrim(p_extra_why) end,
    pf = coalesce((p_kept ->> 'pf')::numeric, 0), esi = coalesce((p_kept ->> 'esi')::numeric, 0), pt = coalesce((p_kept ->> 'pt')::numeric, 0),
    lwf = coalesce((p_kept ->> 'lwf')::numeric, 0), tds = coalesce((p_kept ->> 'tds')::numeric, 0), employer_pf = coalesce((p_kept ->> 'employer_pf')::numeric, 0),
    employer_esi = coalesce((p_kept ->> 'employer_esi')::numeric, 0), employer_lwf = coalesce((p_kept ->> 'employer_lwf')::numeric, 0)
  where id = p_id;
end $$;

-- The month's pay of one entity, paid: every open payslip takes the claims its person is owed, is closed, and those claims are marked paid with the same
-- day and reference. `p_total`: the total the founder saw and paid; if it is no longer that (a claim approved meanwhile), nothing is closed.
create or replace function public.finance_pay_close(p_month date, p_entity uuid, p_on date, p_ref text, p_total numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant(); v_month date := date_trunc('month', p_month)::date; v_total numeric := 0; q pii.payslip; v_ids uuid[]; v_sum numeric;
begin
  if p_on is null or p_on > coalesce(internal.school_day(v_tenant, now()), current_date) then raise exception 'say the day it was paid: today or before'; end if;
  if btrim(coalesce(p_ref, '')) = '' then raise exception 'say the bank reference'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance_pay:' || v_tenant, 0));
  perform internal.finance_pay_fill(v_tenant, v_month);
  if not exists (select from pii.payslip where tenant_id = v_tenant and month = v_month and entity_id = p_entity and closed_at is null) then
    raise exception 'there is no open pay for that entity in that month';
  end if;
  if exists (select from pii.payslip b join pii.payslip o on o.staff_id = b.staff_id and o.month = v_month and o.entity_id = p_entity and o.closed_at is null
             where b.tenant_id = v_tenant and b.month < v_month and b.closed_at is null) then
    raise exception 'an earlier month is still open: close that one first';
  end if;
  if exists (select from pii.payslip p cross join lateral (values ('pf', p.pf + p.employer_pf), ('esi', p.esi + p.employer_esi), ('pt', p.pt), ('lwf', p.lwf + p.employer_lwf), ('tds', p.tds)) i(item, n)
             where p.tenant_id = v_tenant and p.month = v_month and p.entity_id = p_entity and p.closed_at is null and i.n > 0 and not internal.finance_on(p_entity, i.item, v_month)) then
    raise exception 'something is kept back for a switch that is off: open that payslip and save it again';
  end if;
  perform set_config('app.changed_by', 'staff:' || v_me, true);
  for q in select * from pii.payslip where tenant_id = v_tenant and month = v_month and entity_id = p_entity and closed_at is null order by id for update loop
    perform from expense e where e.id in (select c.id from internal.finance_claims_owed(q.staff_id) c) order by e.id for update;
    select coalesce(array_agg(c.id), '{}'), coalesce(sum(c.amount), 0) into v_ids, v_sum from internal.finance_claims_owed(q.staff_id) c;
    update expense set paid_on = p_on, payment_mode = 'With salary', payment_ref = btrim(p_ref), paid_by = v_me where id = any (v_ids);
    update pii.payslip set claims = v_sum, claim_ids = v_ids, paid_on = p_on, paid_ref = btrim(p_ref), closed_at = now(), closed_by = v_me where id = q.id;
    v_total := v_total + q.pay - q.kept + v_sum;
  end loop;
  if v_total is distinct from p_total then raise exception 'the total has changed since you opened the page: look at it again before you close it'; end if;
end $$;

-- The profit and loss with salaries in it (as 20270607090000 wrote it, with the closed payslips added): a month's pay counts once it is closed; the
-- claims paid with it are costs already, in the month they were spent.
create or replace function public.finance_pnl_get(p_from date, p_to date, p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_from date; v_to date;
begin
  perform internal.finance_founder();
  if p_from is null or p_to is null or p_to < p_from or p_to >= p_from + interval '3 years' then raise exception 'choose the months'; end if;
  v_from := date_trunc('month', p_from)::date;
  v_to := date_trunc('month', p_to)::date;
  return coalesce((
    with tag as (
      select distinct on (t.charge_id, t.expense_id) t.* from pii.finance_tag t where t.tenant_id = v_tenant order by t.charge_id, t.expense_id, t.seq desc
    ), charge as (
      -- each charge read as what it is: a reversal as the charge it undoes
      select c.amount, t.business, t.entity_id, o.kind, o.benefit, o.kind = 'instalment' or coalesce(o.benefit in ('sibling', 'pay_in_full'), false) as yearly,
             date_trunc('month', coalesce(o.service_month, o.due_on))::date as month,
             date_trunc('month', f.starts_on)::date as first,
             (extract(year from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) * 12
              + extract(month from age(date_trunc('month', f.ends_on), date_trunc('month', f.starts_on))) + 1)::int as months
      from fee_charge c join fee_charge o on o.id = coalesce(c.reverses, c.id) join tag t on t.charge_id = o.id join fee_plan f on f.id = o.plan_id
      where c.tenant_id = v_tenant
    ), line as (
      select 'income' as side, case when c.kind = 'instalment' then 'Tuition' when c.kind = 'one_time' then 'Admission and one-time fees' when c.kind = 'late_fee' then 'Late fees'
                                    when c.kind = 'benefit' then 'Discounts' else 'Monthly services' end as what,
             c.business, c.entity_id, case when c.yearly then round(c.amount * k.upto / c.months, 2) - round(c.amount * k.before / c.months, 2) else c.amount end as amount
      from charge c
      cross join lateral (select extract(year from age(v_from, c.first)) * 12 + extract(month from age(v_from, c.first)) as a,
                                 extract(year from age(v_to, c.first)) * 12 + extract(month from age(v_to, c.first)) + 1 as z) d
      cross join lateral (select least(greatest(d.a, 0), c.months) as before, least(greatest(d.z, 0), c.months) as upto) k
      where case when c.yearly then k.upto > k.before else c.month between v_from and v_to end
      union all
      select 'cost', b.kind, b.business, b.entity_id, b.amount from pii.finance_bill b
      where b.tenant_id = v_tenant and b.cancelled_at is null and b.for_month between v_from and v_to
      union all
      select 'cost', 'Claims: ' || e.category, t.business, t.entity_id, e.amount from expense e join tag t on t.expense_id = e.id
      where e.tenant_id = v_tenant and internal.finance_claim_stands(e) and date_trunc('month', e.spent_on)::date between v_from and v_to
      union all
      select 'cost', case k.n when 1 then 'Salaries' else 'Employer''s share of PF, ESI and LWF' end, p.business, p.entity_id, case k.n when 1 then p.pay else p.employer end
      from pii.payslip p cross join (values (1), (2)) k(n)
      where p.tenant_id = v_tenant and p.closed_at is not null and p.month between v_from and v_to
    ), total as (
      select side, what, business, sum(amount) as amount, coalesce(sum(amount) filter (where entity_id is null), 0) as unsaid
      from line where p_entity is null or entity_id = p_entity group by side, what, business having sum(amount) <> 0
    )
    select jsonb_agg(to_jsonb(x) order by x.side desc, x.what, x.business) from total x), '[]');
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.payslip_kept(), internal.expense_paid_kept(), public.finance_pay_drop(date), internal.finance_pay_fill(uuid, date), internal.finance_claims_owed(uuid), public.finance_pay_get(date),
  public.finance_salary_set(uuid, date, numeric, text, uuid, uuid, text), public.finance_pay_start(date), public.finance_slip_set(uuid, numeric, numeric, text, jsonb),
  public.finance_pay_close(date, uuid, date, text, numeric) from public;
revoke all on pii.salary, pii.payslip from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.salary, pii.payslip from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_pay_get(date), public.finance_salary_set(uuid, date, numeric, text, uuid, uuid, text), public.finance_pay_start(date), public.finance_pay_drop(date),
      public.finance_slip_set(uuid, numeric, numeric, text, jsonb), public.finance_pay_close(date, uuid, date, text, numeric) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'salary', null, null, null, 'school_wide', 'what each member of staff is paid; only through the finance doors (owners)'),
  ('pii', 'payslip', null, null, null, 'school_wide', 'each month''s pay; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
