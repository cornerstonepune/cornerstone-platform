-- An agreed fee and its own instalments for one child's year (ADR 0228; Nimish, 14 Dec 2026, decision card "Build agreed
-- fees and custom instalments in console Fees as proposed?": "Build; parent also sees concession").
--
-- Nimish and Akanksha agree a fee with a family at admission (₹1,50,000 → ₹1,30,000) and the dates it is paid on. That
-- agreed schedule becomes the family's schedule everywhere: the fee desk, reminders, the pay link and the parent's Fees
-- page already work out what is due from each charge line's `due_on` (fee_due_steps), so nothing else changes.
--
-- * `fee_agreement`: one row per change, never edited: the child's year, the school's fee it replaced, the agreed fee,
--   why, who and when. A later change `supersedes` the one before, so the history is the chain.
-- * `fee_charge.agreement_id`: the instalment lines an agreement wrote point at it.
-- * `public.fee_agree(...)`: the one door. Only someone holding the right `fee_terms` ("Agreed fees"). In one transaction:
--   the child's live instalment lines due after today and the child's live sibling benefit in that plan are reversed
--   (money is never edited, ADR 0144), the new lines are charged, and the agreement is recorded. Lines already due
--   (on or before the school's today) stay exactly as they are and count towards the agreed fee: what is due or paid
--   is never reshaped here (a single due line is still changed with Change, ADR 0185 item 11). Refused, nothing written:
--   no right; no reason; a year the school does not compute (2026-27 is the office's copied sheet); a child not in the
--   family or not charged in that year yet; a family holding a pay-in-full benefit for the year; a line with no name,
--   a date not after today or an amount not above 0; lines that, with the lines already due, do not add up to the agreed
--   fee exactly; a change that leaves the family having paid more than it owes for the year (a refund is its own
--   decision).
-- * `pii.parent_fee_terms(parent)`: what the parent reads: each child's year with an agreed fee, the school's fee, the
--   agreed fee and the instalments. Never the reason or who set it.
-- * The right `fee_terms` (sensitive): given to the Owner role (Nimish, Aseem). Anyone else (Akanksha) is given it on
--   Roles and access.
--
-- ADDITIVE ONLY: one table, one nullable column, two functions, one right. No row of money changes. Written to run twice.

create table if not exists fee_agreement (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  plan_id     uuid not null references fee_plan(id),
  family_id   uuid not null references family(id),
  child_id    uuid not null references child(id),
  school_fee  numeric(12, 2) not null check (school_fee > 0),  -- the year's instalments as the school charged them
  agreed_fee  numeric(12, 2) not null check (agreed_fee > 0),
  reason      text not null check (btrim(reason) <> ''),        -- the office's; never shown to a parent
  set_by      text not null check (btrim(set_by) <> ''),
  staff_id    uuid references staff(id),
  supersedes  uuid unique references fee_agreement(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists fee_agreement_family_idx on fee_agreement (family_id);
-- a child's year has one first agreement; every later one supersedes the newest
create unique index if not exists fee_agreement_first on fee_agreement (plan_id, child_id) where supersedes is null;

alter table fee_charge add column if not exists agreement_id uuid references fee_agreement(id);

create or replace function public.fee_agree(p_family uuid, p_child uuid, p_year text, p_agreed numeric, p_reason text,
                                            p_lines jsonb, p_actor text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me record; v_fp fee_plan; v_today date; l jsonb; v_on_day date; v_amt numeric; v_label text;
  v_kept numeric; v_was numeric; v_seq integer; v_total numeric := 0; v_prev fee_agreement; v_school numeric;
  v_before numeric; v_after numeric; a uuid; v_note text;
begin
  select * into v_me from internal.resolve_staff();
  if v_me.staff_id is null or not ('fee_terms' = any (public.my_rights())) then
    raise exception 'only someone who may agree fees can set an agreed fee';
  end if;
  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'an agreed fee says why';
  end if;
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'an agreed fee says who set it';
  end if;
  if p_agreed is null or p_agreed <= 0 or p_agreed <> round(p_agreed, 2) then
    raise exception 'an agreed fee is an amount above 0';
  end if;
  select * into v_fp from fee_plan p where p.tenant_id = v_me.tenant_id and p.year_label = p_year;
  if v_fp.id is null or v_fp.rules <> 'computed' then
    raise exception 'an agreed fee is set only on a year the school computes';
  end if;
  if not exists (select from family_child fc where fc.tenant_id = v_me.tenant_id and fc.family_id = p_family
                 and fc.child_id = p_child) then
    raise exception 'that child is not in that family';
  end if;
  -- one change at a time for a child's year
  perform pg_advisory_xact_lock(hashtext('fee agreement'), hashtext(v_fp.id::text || p_child::text));
  v_today := internal.school_day(v_me.tenant_id, now());

  select coalesce(sum(c.amount) filter (where c.due_on <= v_today), 0), coalesce(sum(c.amount), 0),
         coalesce(max(c.instalment_seq), 0)
    into v_kept, v_was, v_seq
  from fee_charge c
  where c.plan_id = v_fp.id and c.child_id = p_child and c.family_id = p_family and c.kind = 'instalment'
    and not exists (select 1 from fee_charge r where r.reverses = c.id);
  if v_was = 0 then
    raise exception 'the year is not charged for this child yet';
  end if;
  if exists (select 1 from fee_charge c where c.plan_id = v_fp.id and c.family_id = p_family and c.kind = 'benefit'
             and c.benefit = 'pay_in_full' and not exists (select 1 from fee_charge r where r.reverses = c.id)) then
    raise exception 'this family paid the year in full: correct its fee by hand';
  end if;

  if jsonb_typeof(coalesce(p_lines, 'null')) <> 'array' then
    raise exception 'the instalments are a list';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_label := btrim(coalesce(l ->> 'label', ''));
    begin
      v_on_day := (l ->> 'due_on')::date;
      v_amt := (l ->> 'amount')::numeric;
    exception when others then
      raise exception 'an instalment has a date and an amount';
    end;
    if v_label = '' then
      raise exception 'an instalment has a name';
    end if;
    if v_on_day is null or v_on_day <= v_today then
      raise exception 'a new instalment is due after today';
    end if;
    if v_amt is null or v_amt <= 0 or v_amt <> round(v_amt, 2) then
      raise exception 'an instalment is an amount above 0';
    end if;
    v_total := v_total + v_amt;
  end loop;
  if v_kept + v_total <> p_agreed then
    raise exception 'the instalments add up to % (% already due) and the agreed fee is %', v_kept + v_total, v_kept, p_agreed;
  end if;

  -- the school's fee: the one the first agreement replaced, else the year's instalments as charged now
  select * into v_prev from fee_agreement x where x.plan_id = v_fp.id and x.child_id = p_child
    and not exists (select 1 from fee_agreement n where n.supersedes = x.id);
  v_school := coalesce(v_prev.school_fee, v_was);
  select coalesce(sum(y.balance), 0) into v_before from fee_year_account y where y.family_id = p_family and y.plan_id = v_fp.id;

  insert into fee_agreement (tenant_id, plan_id, family_id, child_id, school_fee, agreed_fee, reason, set_by, staff_id,
                             supersedes)
  values (v_me.tenant_id, v_fp.id, p_family, p_child, v_school, p_agreed, btrim(p_reason), btrim(p_actor), v_me.staff_id, v_prev.id)
  returning id into a;

  v_note := 'Agreed fee: ' || btrim(p_reason);
  insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note, recorded_by)
  select c.tenant_id, c.plan_id, c.family_id, c.child_id, 'reversal', 'Reversal: ' || c.label, -c.amount, c.due_on, c.id,
         v_note, btrim(p_actor)
  from fee_charge c
  where c.plan_id = v_fp.id and c.child_id = p_child and c.family_id = p_family
    and ((c.kind = 'instalment' and c.due_on > v_today) or (c.kind = 'benefit' and c.benefit = 'sibling'))
    and not exists (select 1 from fee_charge r where r.reverses = c.id)
  order by c.due_on, c.id;

  for l in select * from jsonb_array_elements(p_lines) loop
    v_seq := v_seq + 1;
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, note,
                            recorded_by, agreement_id)
    values (v_me.tenant_id, v_fp.id, p_family, p_child, 'instalment', v_seq, btrim(l ->> 'label'), (l ->> 'amount')::numeric,
            (l ->> 'due_on')::date, v_note, btrim(p_actor), a);
  end loop;

  select coalesce(sum(y.balance), 0) into v_after from fee_year_account y where y.family_id = p_family and y.plan_id = v_fp.id;
  if v_after < 0 and v_after < v_before then
    raise exception 'the family has paid more than the agreed fee: a refund is decided on its own';
  end if;
  return a;
end $$;

-- The parent's read: each child's year with an agreed fee, as the parent sees it (school's fee, agreed fee, the
-- instalments). Starts from public.parent, so a parent reaches only their own family's; never the reason or who.
create or replace function pii.parent_fee_terms(p_parent uuid)
returns table (child_first_name text, year_label text, school_fee numeric, agreed_fee numeric, lines jsonb)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (select p.tenant_id, p.family_id from public.parent p where p.id = p_parent)
  select pc.first_name, fp.year_label, a.school_fee, a.agreed_fee,
         coalesce((select jsonb_agg(jsonb_build_object('label', c.label, 'due_on', c.due_on, 'amount', c.amount)
                                    order by c.due_on, c.instalment_seq)
                   from public.fee_charge c
                   where c.plan_id = a.plan_id and c.child_id = a.child_id and c.family_id = a.family_id
                     and c.kind = 'instalment'
                     and not exists (select 1 from public.fee_charge r where r.reverses = c.id)), '[]'::jsonb)
  from me
  join public.fee_agreement a on a.tenant_id = me.tenant_id and a.family_id = me.family_id
  join public.fee_plan fp on fp.id = a.plan_id
  left join pii.child pc on pc.child_id = a.child_id
  where not exists (select 1 from public.fee_agreement n where n.supersedes = a.id)
  order by fp.starts_on, pc.first_name
$$;

revoke all on function public.fee_agree(uuid, uuid, text, numeric, text, jsonb, text), pii.parent_fee_terms(uuid)
  from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on fee_agreement to app_web;
    grant execute on function public.fee_agree(uuid, uuid, text, numeric, text, jsonb, text), pii.parent_fee_terms(uuid)
      to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on fee_agreement to app_engine;
  end if;
end $$;

-- The right: in the vocabulary (sensitive: it lowers what a family owes), given to the Owner role.
update public.config c
set value = c.value || '[{"code": "fee_terms", "label": "Agreed fees", "group": "office", "sensitive": true}]'::jsonb
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'fee_terms');

-- as 20270319090000, with `fee_terms` for the Owner (a new school starts so)
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  teaching constant text[] := array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                    'tickets', 'timetable', 'today'];
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  -- Owner (Nimish, 8 Dec 2026): held by the founders, manages every role including itself. Given by a grant, never by
  -- this file.
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  -- Curriculum lead (ADR 0199): reads the whole school's children's work to shape the curriculum
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'curriculum_lead', 'Curriculum lead', 'campus', array['head', 'coordinator'], false, 15, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fee_terms', 'fees',
        'leave', 'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register']
      when r.code = 'curriculum_lead' then array['assessments', 'children', 'curriculum', 'leave', 'money', 'stock', 'timetable', 'today']
      -- teaching roles in the 'everything' group: the teaching screens, no money or family screens (ADR 0199)
      when r.code in ('mentor', 'special_educator', 'curriculum_team') then teaching
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today']
      when r.access_group = 'own_classes' then teaching
      else array['leave', 'money'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

-- the schools already here: the Owner gains it even where its rights were saved on Roles and access (Nimish asked that
-- the owners hold it, 14 Dec 2026); an owner can take it off again there
update role r set rights = array(select distinct x from unnest(r.rights || array['fee_terms']) x order by x), updated_at = now()
where r.code = 'owner' and r.rights <> '{}' and not 'fee_terms' = any (r.rights);

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'fee_agreement', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
