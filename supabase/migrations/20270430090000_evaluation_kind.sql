-- ADR 0247: a paper may be an Evaluation (Nimish, 17 Dec 2026: "we need to add one assessment type, called
-- 'Evaluation'"). It is sat in class like a class assessment and is read, checked and reported the same way; it is a
-- kind of its own so the term's evaluation is listed, filtered and named apart from the weekly class assessments.
alter table prescription drop constraint if exists prescription_kind_check;
alter table prescription add constraint prescription_kind_check check (kind in ('practice', 'assessment', 'evaluation'));

alter table sheet_instance drop constraint if exists sheet_instance_kind_check;
alter table sheet_instance add constraint sheet_instance_kind_check
  check (kind is null or kind in ('practice', 'assessment', 'evaluation', 'focus', 'custom'));
