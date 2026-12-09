-- ADR 0190: the school's attendance report is kept per program. A child in daycare has a class row and a Daycare row on
-- the same day; keyed by child and day, the second overwrote the first. The key now names the program, so both stay and
-- the class's attendance reads only the class programs (`attendance.care_programs`, seed). `how` keeps how the in-time
-- was marked: 'gate' for the report's "(QR)", 'hand' for "(AT)". The staff name is never kept (CP-42).
--
-- ADDITIVE: one column, one key swapped for a wider one (every existing row keeps its program, so nothing is lost).
-- No table, no function. Written to run twice.

alter table attendance add column if not exists how text check (how is null or how in ('gate', 'hand'));
comment on column attendance.how is 'How the in-time was marked, from the report''s "In Marked by": gate (QR scan) or hand (marked by a person); null when the report says neither (ADR 0190). Never who.';

alter table attendance drop constraint if exists attendance_tenant_id_child_id_on_date_key;
do $$
begin
  if not exists (select from pg_constraint where conname = 'attendance_tenant_child_day_program_key') then
    alter table attendance add constraint attendance_tenant_child_day_program_key unique (tenant_id, child_id, on_date, program);
  end if;
end $$;
