-- One more reason on the exceptions list (ADR 0219 item 3a): the admissions portal named a parent for a family already
-- in the record who is not on it. The portal never adds a parent, phone or email to an existing family (that could give
-- a stranger's email a parent's sign-in); the office confirms and adds them on the family page.
alter table pii.family_exception drop constraint if exists family_exception_reason_check;
alter table pii.family_exception add constraint family_exception_reason_check
  check (reason in ('daycare_only', 'top_grade', 'unknown_programme', 'two_grades', 'no_campus', 'name_matches_two',
                    'not_in_file', 'two_families', 'parent_to_confirm'));
