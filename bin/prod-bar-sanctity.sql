-- The live data-sanctity checks of the production bar (bin/prod-bar, line 4). Read-only, counts only: no row names a
-- child, a parent or a member of staff. Every row must read 0. Run in a read-only transaction.
with ay as (select id from academic_year where now()::date between starts_on and ends_on order by starts_on desc limit 1),
open_enrol as (select * from enrolment where to_date is null or to_date > now()::date),
live_pay as (select p.* from fee_payment p where p.reverses is null and not exists (select 1 from fee_payment r where r.reverses = p.id)),
live_charge as (select c.* from fee_charge c where c.kind <> 'reversal' and not exists (select 1 from fee_charge r where r.reverses = c.id))
select * from (values
  ('grade: child.band disagrees with this year''s programme',
     (select count(*) from child c join year_programme yp on yp.child_id = c.id and yp.academic_year_id = (select id from ay)
      where c.active and c.band is not null and c.band <> yp.grade_code)),
  ('grade: active child with no programme this year',
     (select count(*) from child c where c.active and (select id from ay) is not null
      and not exists (select 1 from year_programme yp where yp.child_id = c.id and yp.academic_year_id = (select id from ay)))),
  ('grade: programme disagrees with the open class',
     (select count(*) from year_programme yp join open_enrol e on e.child_id = yp.child_id
      join school_class sc on sc.id = e.class_id and sc.academic_year_id = yp.academic_year_id
      where yp.academic_year_id = (select id from ay) and sc.grade_code <> yp.grade_code)),
  ('class: child in two open classes', (select count(*) from (select child_id from open_enrol group by 1 having count(*) > 1) x)),
  ('family: active child with no family',
     (select count(*) from child c where c.active and not exists (select 1 from family_child f where f.child_id = c.id))),
  ('family: child in two families', (select count(*) from (select child_id from family_child group by 1 having count(*) > 1) x)),
  ('family: family with no child',
     (select count(*) from family f where not exists (select 1 from family_child fc where fc.family_id = f.id))),
  ('family: family with no parent',
     (select count(*) from family f where not exists (select 1 from parent p where p.family_id = f.id))),
  ('names: child with no name record',
     (select count(*) from child c where not exists (select 1 from pii.child p where p.child_id = c.id))),
  ('names: name record with no child',
     (select count(*) from pii.child p where not exists (select 1 from child c where c.id = p.child_id))),
  ('duplicates: two children, same name and birthday',
     (select count(*) from (select lower(btrim(first_name)), lower(btrim(coalesce(last_name, ''))), birthday from pii.child
      group by 1, 2, 3 having count(*) > 1) x)),
  ('duplicates: two children, same full name',
     (select count(*) from (select lower(btrim(first_name)), lower(btrim(coalesce(last_name, ''))) from pii.child
      group by 1, 2 having count(*) > 1) x)),
  ('duplicates: two parents, same phone',
     (select count(*) from (select regexp_replace(phone, '\D', '', 'g') from pii.parent where phone is not null
      group by 1 having count(*) > 1) x)),
  ('duplicates: two staff, same email',
     (select count(*) from (select lower(email) from pii.staff where email is not null group by 1 having count(*) > 1) x)),
  ('attendance: same child, day and programme twice',
     (select count(*) from (select child_id, on_date, program from attendance group by 1, 2, 3 having count(*) > 1) x)),
  ('attendance: a day in both attendance tables',
     (select count(*) from attendance a join register_mark r on r.child_id = a.child_id and r.on_date = a.on_date)),
  ('money: a transfer reference counted twice',
     (select count(*) from (select lower(btrim(reference)) from live_pay where route = 'transfer' and btrim(coalesce(reference, '')) <> ''
      group by 1 having count(*) > 1) x)),
  ('money: the same instalment charged twice',
     (select count(*) from (select plan_id, child_id, instalment_seq from live_charge where kind = 'instalment'
      group by 1, 2, 3 having count(*) > 1) x)),
  ('money: a charge for a child outside that family',
     (select count(*) from live_charge c where c.child_id is not null
      and not exists (select 1 from family_child fc where fc.child_id = c.child_id and fc.family_id = c.family_id))),
  ('money: a transfer with no reference',
     (select count(*) from live_pay where route = 'transfer' and btrim(coalesce(reference, '')) = '')),
  ('money: a year with a negative balance', (select count(*) from fee_year_account where balance < 0)),
  ('money: a charge on an inactive child',
     (select count(*) from fee_charge c join child ch on ch.id = c.child_id where not ch.active))
) as t(check_name, n);
