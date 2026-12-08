-- The parent's Pay page reads one door (SO-care frame 6, ticket #1136; ADR 0159 item 6, ADR 0169).
--
-- `fee_charge`, `fee_payment`, `config` and `pii.payment_claim` are not the parent's to select: the site, signed in as
-- a parent, reads none of them directly (apps/web/app/parent/data.ts). `pii.parent_pay(parent)` gives the signed-in
-- parent, for their own family only, as one jsonb:
--   * `pay_to`: config `fees.pay_to` as the office keeps it (UPI id, account name, number, IFSC), never a constant;
--   * `lines`: what is due now, line by line, oldest first (due_on, created_at, id), each with what is still to pay on it.
--     The family's payments (`fee_account.paid`, as `pii.parent_account`'s due_now reads them) cover the oldest charge
--     first, exactly as the fee desk does (ADR 0159 item 6); a reversal and the line it reverses are left out (they net
--     to nought). Only lines due on or before the school's today with something left to pay. Their sum is
--     `pii.parent_account`'s due_now. `service`: 'school' (any line not a service), 'daycare', 'after_school' or
--     'transport'; `state`: 'checking' while a claim of the family waits for the office, else 'not_paid';
--   * `claims`: the family's payment claims, newest first: amount, paid_on, reference, status, the office's reason.
--     Never the screenshot's id: where the file sits is the office's business, not the page's (ADR 0169).
-- It writes nothing. A parent id that names no parent gets null.
create or replace function pii.parent_pay(p_parent uuid) returns jsonb
language sql stable security definer set search_path = pii, public, pg_temp as $$
  with me as (
    select p.tenant_id, p.family_id, internal.school_day(p.tenant_id, now()) as today from public.parent p
    where p.id = p_parent
  ), paid as (
    select coalesce((select a.paid from public.fee_account a, me where a.family_id = me.family_id), 0) as total
  ), counted as (
           -- a benefit (negative line) counts first, so the lines shown always add up to due_now (uuid order never decides)
    select c.id, c.kind, c.service, c.label, c.child_id, c.due_on, c.created_at, c.amount,
           sum(c.amount) over (order by (c.amount < 0) desc, c.due_on, c.created_at, c.id) as running
    from public.fee_charge c, me
    where c.family_id = me.family_id and c.due_on <= me.today
      and c.reverses is null and not exists (select 1 from public.fee_charge y where y.reverses = c.id)
  ), owing as (
    select k.*, least(k.amount, k.running - (select total from paid))::numeric(12, 2) as left_to_pay from counted k
  )
  select jsonb_build_object(
    'pay_to', (select cf.value from public.config cf, me where cf.tenant_id = me.tenant_id and cf.key = 'fees.pay_to'),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'charge_id', o.id,
               'service', case when o.kind = 'service' then o.service else 'school' end,
               'label', o.label,
               'child_first_name', pc.first_name,
               'due_on', o.due_on,
               'amount', o.left_to_pay,
               'state', case when exists (select 1 from pii.payment_claim cl, me
                                          where cl.family_id = me.family_id and cl.status = 'submitted')
                             then 'checking' else 'not_paid' end)
             order by o.due_on, o.created_at, o.id)
      from owing o left join pii.child pc on pc.child_id = o.child_id
      where o.amount > 0 and o.left_to_pay > 0), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cl.id, 'amount', cl.amount, 'paid_on', cl.paid_on, 'reference', cl.reference,
               'status', cl.status, 'reason', cl.reason, 'created_at', cl.created_at)
             order by cl.created_at desc, cl.id)
      from pii.payment_claim cl, me where cl.family_id = me.family_id), '[]'::jsonb))
  from me
$$;

revoke all on function pii.parent_pay(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_pay(uuid) to app_web;
  end if;
end $$;
