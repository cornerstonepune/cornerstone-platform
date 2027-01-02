-- An invoice may go out before its day (ADR 0335; Nimish, 2 Jan 2027: "for any parent, the capability to raise an invoice").
--
-- Until now a pay link could be sent only once something was already due. The office now raises an invoice on the family's page: what it is for
-- (everything, or school fees, transport, or daycare and clubs alone) and up to which day.
--   * `parent_pay_link` gains `upto` and `covers`: what the link asks for. Both empty is a reminder, as before: what is due the day it is opened.
--   * `pii.office_pay_link` takes them and keeps them; `pii.pay_link_asks(token_hash)` gives them back to the pay page while the link stands.
--   * `pii.parent_pay` takes them too: the lines due by `upto` are what is asked, and with `upto` nothing else is offered. Called with the parent
--     alone it answers exactly as before (the signed-in Pay page).
--   * `fee_add_charge` knows `other`: something else with a name of its own (a picnic, a kit), as often as it happens. A one-time line, school fees.
-- No stored row changes. Written to run twice. The old one-argument calls keep working while the site and the engine are released.

alter table parent_pay_link add column if not exists upto date;
alter table parent_pay_link add column if not exists covers text;
alter table parent_pay_link drop constraint if exists parent_pay_link_covers_check;
alter table parent_pay_link add constraint parent_pay_link_covers_check check (covers in ('school', 'transport', 'care'));

drop function if exists pii.office_pay_link(uuid, uuid, text, text);
create or replace function pii.office_pay_link(p_tenant uuid, p_parent uuid, p_token_hash text, p_actor text,
                                                p_upto date default null, p_covers text default null) returns timestamptz
language plpgsql volatile security definer set search_path = pii, public, pg_temp as $$
declare days int; ends timestamptz;
begin
  if btrim(coalesce(p_actor, '')) = '' or coalesce(p_token_hash, '') = '' then
    raise exception 'a pay link names who made it and holds its token''s hash';
  end if;
  if not internal.pay_link_on(p_tenant) then
    raise exception 'pay links are switched off' using errcode = '42501';
  end if;
  if not exists (
    select 1 from pii.parent pp
    where pp.tenant_id = p_tenant and pp.parent_id = p_parent and pp.phone is not null
      and pii.parent_by_phone(p_tenant, pp.phone) = p_parent
  ) then
    raise exception 'this parent has no number the school can send a link to';
  end if;
  select least(greatest(case when jsonb_typeof(c.value->'days') = 'number' then floor((c.value->>'days')::numeric)::int end, 1), 14) into days
  from public.config c where c.tenant_id = p_tenant and c.key = 'fees.pay_link';
  ends := now() + make_interval(days => coalesce(days, 14));
  -- one live pay link a parent: the older ones end now (two presses at once wait for each other)
  perform pg_advisory_xact_lock(hashtext('office_pay_link:' || p_parent::text));
  update public.parent_pay_link set expires_at = now(), updated_at = now()
  where tenant_id = p_tenant and parent_id = p_parent and expires_at > now();
  insert into public.parent_pay_link (tenant_id, parent_id, token_hash, made_by, expires_at, upto, covers)
  values (p_tenant, p_parent, p_token_hash, btrim(p_actor), ends, p_upto, p_covers);
  return ends;
end $$;

create or replace function pii.pay_link_asks(p_token_hash text) returns jsonb
language sql stable security definer set search_path = pii, public, pg_temp as $$
  select jsonb_build_object('upto', l.upto, 'covers', l.covers) from public.parent_pay_link l
  where l.token_hash = p_token_hash and l.expires_at > now() and internal.pay_link_on(l.tenant_id)
$$;

-- The Pay page: the lines asked for now, and `coming`: those falling due by the end of next month, which a family may pay ahead (ADR 0248 item 3).
-- An invoice (`p_upto`) asks for the lines due by its day and offers nothing else.
drop function if exists pii.parent_pay(uuid);
create or replace function pii.parent_pay(p_parent uuid, p_upto date default null, p_covers text default null) returns jsonb
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), owing as (
    select c.id, l.care, public.fee_covers(l.service) as covers, l.service as account, case when c.kind = 'service' then c.service when l.service = 'clubs' then 'after_school' else l.service end as service, c.label, pc.first_name,
           c.due_on, c.created_at, l.left_to_pay, c.due_on <= greatest(me.today, p_upto) as due,
           exists (select 1 from pii.payment_claim cl where cl.family_id = me.family_id and cl.status = 'submitted'
                   and (cl.covers is null or cl.covers = public.fee_covers(l.service))) as checking
    from me cross join lateral public.fee_lines_left('infinity', me.family_id) l
    join public.fee_charge c on c.id = l.charge_id
    left join pii.child pc on pc.child_id = c.child_id
    where l.left_to_pay > 0 and (p_covers is null or public.fee_covers(l.service) = p_covers)
      and c.due_on < case when p_upto is null then (date_trunc('month', me.today) + interval '2 months')::date else greatest(me.today, p_upto) + 1 end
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

revoke all on function pii.office_pay_link(uuid, uuid, text, text, date, text), pii.pay_link_asks(text), pii.parent_pay(uuid, date, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_pay(uuid, date, text), pii.pay_link_asks(text) to app_web;
    revoke execute on function pii.office_pay_link(uuid, uuid, text, text, date, text) from app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.office_pay_link(uuid, uuid, text, text, date, text) to app_engine;
  end if;
end $$;

-- ------------------------------------------------------------------ something else, with a name

create or replace function fee_add_charge(p_tenant uuid, p_child uuid, p_year text, p_type text, p_amount numeric,
                                          p_due_on date, p_label text, p_note text, p_actor text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  fp fee_plan; fam uuid; made uuid; lbl text; seq integer;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a charge says who added it' using hint = 'charge_no_actor';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'an amount is above 0, in rupees and paise' using hint = 'charge_amount';
  end if;
  if p_due_on is null then
    raise exception 'a charge has a due date' using hint = 'charge_due';
  end if;
  select * into fp from fee_plan where tenant_id = p_tenant and year_label = p_year;
  if fp.id is null then
    raise exception 'no fee year %', p_year using hint = 'charge_year';
  end if;
  select fc.family_id into fam from family_child fc join child c on c.id = fc.child_id and c.active
  where fc.child_id = p_child and fc.tenant_id = p_tenant;
  if fam is null then
    raise exception 'not an active child of a family of this school' using errcode = '42501';
  end if;
  if p_type in ('late_fee', 'referral', 'switching') and note is null then
    raise exception 'say why: a late fee or a benefit always has a reason' using hint = 'charge_note';
  end if;
  lbl := nullif(btrim(coalesce(p_label, '')), '');

  if p_type = 'other' then
    if lbl is null then
      raise exception 'something else has a name: the words the parent reads' using hint = 'charge_label';
    end if;
    -- its own code each time, so a family may be asked for two picnics in one year
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, one_time_code, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'one_time', 'other_' || left(replace(gen_random_uuid()::text, '-', ''), 12), lbl,
            p_amount, p_due_on, note, p_actor)
    returning id into made;
  elsif p_type in ('registration', 'admission') then
    if exists (select 1 from fee_charge c where c.plan_id = fp.id and c.child_id = p_child and c.kind = 'one_time'
                 and c.one_time_code = p_type) then
      raise exception 'the % fee is charged once a year', p_type using hint = 'charge_once';
    end if;
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, one_time_code, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'one_time', p_type,
            coalesce(lbl, case p_type when 'registration' then 'Registration fee' else 'Admission fee (one-time)' end),
            p_amount, p_due_on, note, p_actor)
    returning id into made;
  elsif p_type in ('seat', 'annual_fee') then
    if fp.rules = 'computed' then
      raise exception '% fees come from the fee rules: change them with Set agreed fee', p_year
        using hint = 'charge_computed';
    end if;
    if p_type = 'seat' and exists (
      select 1 from fee_charge c where c.plan_id = fp.id and c.child_id = p_child and c.kind = 'instalment'
        and c.instalment_seq = 1 and not exists (select 1 from fee_charge x where x.reverses = c.id)) then
      raise exception 'the child already has a seat booking advance this year' using hint = 'charge_once';
    end if;
    select case when p_type = 'seat' then 1
                else greatest(1, coalesce(max(c.instalment_seq), 1)) + 1 end
    into seq from fee_charge c where c.plan_id = fp.id and c.child_id = p_child and c.kind = 'instalment';
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'instalment', seq,
            coalesce(lbl, case p_type when 'seat' then 'Seat booking advance' else 'Annual fee' end),
            p_amount, p_due_on, note, p_actor)
    returning id into made;
  elsif p_type = 'late_fee' then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, note, recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'late_fee', coalesce(lbl, 'Late payment fee'), p_amount, p_due_on, note,
            p_actor)
    returning id into made;
  elsif p_type in ('referral', 'switching') then
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on, note,
                            recorded_by)
    values (p_tenant, fp.id, fam, p_child, 'benefit', p_type,
            coalesce(lbl, case p_type when 'referral' then 'Referral benefit' else 'Switching benefit' end),
            -p_amount, p_due_on, note, p_actor)
    returning id into made;
  else
    raise exception 'not a kind of charge: %', p_type using hint = 'charge_type';
  end if;
  return made;
end $$;
