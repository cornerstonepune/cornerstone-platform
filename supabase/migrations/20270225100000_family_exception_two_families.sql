-- One more reason on the exceptions list (ADR 0143, item 13): a file row whose parents' numbers belong to two families
-- already in the record. The import puts the row in the older family and lists it for the office; it never merges two
-- families itself.
alter table pii.family_exception drop constraint if exists family_exception_reason_check;
alter table pii.family_exception add constraint family_exception_reason_check
  check (reason in ('daycare_only', 'top_grade', 'unknown_programme', 'two_grades', 'no_campus', 'name_matches_two',
                    'not_in_file', 'two_families'));
