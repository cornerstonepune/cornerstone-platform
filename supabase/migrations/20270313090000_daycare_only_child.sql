-- A daycare-only child is a child (ADR 0194 item 2, reverses ADR 0143 item 6).
--
--   * `year_programme.grade_code` may be empty, and only when the year is daycare only (`daycare` true): such a child is
--     a `child` (no `band`), in its family, on a campus, bookable for daycare (ADR 0157), with no class.
--   * `engine family tidy` makes the open `daycare_only` exception lines into these children; nothing here moves a row.
--
-- ADDITIVE ONLY: one column loosened, one check. Written to run twice.

alter table year_programme alter column grade_code drop not null;

alter table year_programme drop constraint if exists year_programme_grade_or_daycare;
alter table year_programme add constraint year_programme_grade_or_daycare check (grade_code is not null or daycare);
