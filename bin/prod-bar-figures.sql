-- One home for each figure (ADR 0330; bin/prod-bar, line 17). The same figure reached two ways must be one figure. Read-only, counts only:
-- no row names a child, a parent or a member of staff. Every row must read 0. docs/figures.md is the map of the figures.
with days as (select tenant_id, internal.school_day(id, now()) as today from (select id as tenant_id, id from tenant) t),
account as (select family_id, plan_id, owed, paid, balance from fee_year_account),
steps as (
  select s.family_id, s.plan_id, sum(s.amount) as owed, sum(s.paid) as paid,
         sum(greatest(0, s.amount - s.paid)) filter (where s.due_on <= d.today) as late
  from fee_due_step s join days d on d.tenant_id = s.tenant_id group by s.family_id, s.plan_id),
services as (
  select s.family_id, s.plan_id, sum(s.amount) as owed, sum(s.paid) as paid,
         sum(greatest(0, s.amount - s.paid)) filter (where s.due_on <= d.today) as late
  from fee_service_step s join days d on d.tenant_id = s.tenant_id group by s.family_id, s.plan_id)
select * from (values
  ('fees: a balance that is not owed less paid', (select count(*) from account where balance <> owed - paid)),
  ('fees: a year that is not the sum of its due dates',
     (select count(*) from account a full join steps s using (family_id, plan_id) where coalesce(a.owed, 0) <> coalesce(s.owed, 0) or coalesce(a.paid, 0) <> coalesce(s.paid, 0))),
  ('fees: a year that is not the sum of its services',
     (select count(*) from account a full join services s using (family_id, plan_id) where coalesce(a.owed, 0) <> coalesce(s.owed, 0) or coalesce(a.paid, 0) <> coalesce(s.paid, 0))),
  ('fees: what is past due differs by service and by date',
     (select count(*) from steps a full join services s using (family_id, plan_id) where coalesce(a.late, 0) <> coalesce(s.late, 0))),
  ('fees: money received that is in no year',
     (select count(*) from (select (select coalesce(sum(amount), 0) from fee_payment) - (select coalesce(sum(paid), 0) from account) as gap) x where gap <> 0)),
  ('attendance: a child with two marks on one day', (select count(*) from (select 1 from child_day group by tenant_id, child_id, on_date having count(*) > 1) x)),
  ('attendance: a year that is not its days',
     (select count(*) from child_attendance a where a.present + a.absent + a.leave
        <> (select count(*) from child_day d where d.child_id = a.child_id and d.on_date between a.starts_on and a.ends_on))),
  ('skills: one skill set counted twice for a child', (select count(*) from (select 1 from child_set_state group by tenant_id, child_id, set_code having count(*) > 1) x)),
  ('skills: a skill that stands above its weakest part',
     (select count(*) from child_set_state w where exists (
        select 1 from child_skill_state s join skill k on k.tenant_id = s.tenant_id and k.code = w.set_code and k.rung_code = s.rung_code and s.skill_code = any(k.registry_codes)
        join child_state c on c.tenant_id = s.tenant_id and c.code = s.state
        where s.child_id = w.child_id and s.kind = 'written' and s.n_events > 0 and c.severity < w.severity))),
  ('objectives: one objective counted twice', (select count(*) from (select 1 from taught_objective group by tenant_id, code having count(*) > 1) x))
) as t(check_name, n);
