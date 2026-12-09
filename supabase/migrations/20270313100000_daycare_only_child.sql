-- A daycare-only child is a child (ADR 0194 item 2, reverses ADR 0143 item 6).
--
--   * `year_programme.grade_code` may be empty, and only when the year is daycare only (`daycare` true): such a child is
--     a `child` (no `band`), in its family, on a campus, bookable for daycare (ADR 0157), with no class.
--   * `engine family tidy` makes the open `daycare_only` exception lines into these children; nothing here moves a row.
--
-- ADDITIVE ONLY: one column loosened, one check, three cascades made NO ACTION. Written to run twice.

alter table year_programme alter column grade_code drop not null;

alter table year_programme drop constraint if exists year_programme_grade_or_daycare;
alter table year_programme add constraint year_programme_grade_or_daycare check (grade_code is not null or daycare);

-- Evidence, consent and hand-checked cases are never deleted (their append-only triggers): so a child's row never
-- cascades into them. A child they name stays; a child nothing names can be deleted (ADR 0194 item 5) without
-- the cascade reaching a kept table. Same columns, same target, NO ACTION instead of CASCADE.
alter table evidence_event drop constraint if exists evidence_event_child_id_fkey;
alter table evidence_event add constraint evidence_event_child_id_fkey foreign key (child_id) references child(id);
alter table consent drop constraint if exists consent_child_id_fkey;
alter table consent add constraint consent_child_id_fkey foreign key (child_id) references child(id);
alter table eval_case drop constraint if exists eval_case_child_id_fkey;
alter table eval_case add constraint eval_case_child_id_fkey foreign key (child_id) references child(id);
