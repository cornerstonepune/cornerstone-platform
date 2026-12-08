# Handoff: SO-attendance plan (Register becomes Attendance; the school's report fills history)

Date: 2026-12-08. Plan: drawing, ADR 0190, one additive migration, seed config, tests. Nothing on live changes for
people until the build merges; loading the real export into live waits for Nimish's OK.

## Done
- design/wireframes/SO-attendance.html (Overview tab, laptop). Shots: /mnt/project-files/attendance/shots/.
- docs/adr/0190: one page /attendance in Teaching, report kept per program, import with dry run, one day-mark rule,
  % leaves unmarked days out (Nimish card 8 Dec), overview + children tabs, EntityLink.
- supabase/migrations/20270310090000_attendance_by_program.sql: key (tenant, child, day, program), column `how`.
- supabase/seed/config.json: attendance.care_programs, attendance.watch_pct.
- Tests (red until built): packages/engine/tests/test_attendance_import.py, apps/web/tests/u190-attendance.spec.ts,
  fixture apps/web/tests/fixtures/attendance-export.xlsx (no real name). Existing tests moved to the new line/heading:
  menu.ts, u13, u62, u171, u182.

## Next (one build)
1. Engine: `read_xlsx`, `load(dry_run=)`, `days`, `overview` in core/attendance.py; route POST /attendance/import;
   openpyxl dependency; children-reads.ts "last seen" ignores care programs.
2. Web: /attendance (tabs today | overview | children), /children/register redirects, menu line in Teaching,
   "Load attendance report" dialog (dry run, then Load N rows). EntityLink (PR 1261) for child and class names.

## Blocked / open
- Start times for programs other than K2 (no late from the report until the school gives them).
- Staff export: not this page (ADR 0173's work).
