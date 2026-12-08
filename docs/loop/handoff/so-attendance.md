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

## Built (builder, 8 Dec 2026)
- Engine: `read_xlsx`, `load(dry_run=)` (per program, `how`), `days`, `overview` (in `core/attendance_view.py`, re-exported by
  `core/attendance.py`); routes `POST /attendance/import` (coordinators, dry run by default, 422 unreadable) and
  `POST /attendance/overview` (coordinator: all or `class_ids`; others: the `class_ids` the website sends from `staff.classes`, else
  held grants). Class sums (`child`, `klass`) now skip care programs. `openpyxl` added. `engine-routes.ts` regenerated.
- Web: `/attendance` (tabs today | overview | children, `?from&to&class`), Today tab = the old register code moved; `/children/register`
  redirects (next.config.ts, query carried; its page.tsx is only the fallback). Menu line "Attendance" in Teaching (section key stays
  `register`: it is the right's code in `access.rights`). "Load attendance report" form (dry run, then "Load N rows"). Child/class links
  go through `entity.tsx` (one-line swap to EntityLink when PR 1261 lands). children-reads.ts "last seen" ignores care programs.

## Blocked / open
- Start times for programs other than K2 (no late from the report until the school gives them).
- Staff export: not this page (ADR 0173's work).
- BLOCKED (test): u190 test 2 expects the class row to contain "80%". Class: STEADY 5 present; AWAY 1 present, 3 absent, Friday
  unmarked; third child no marks. ADR item 5 (present / (present+absent+leave), unmarked left out) gives 6/9 = 66.7%, and test 3 in
  the same file agrees with that rule for a child (25%). 80% only comes from 12/15 (unmarked counted as not absent), which contradicts
  the ADR. Built to the ADR; the test or the ADR needs the planner's call.
- BLOCKED (grant): the engine role `app_engine` has no grant on `pii.child`, which the existing name matching (CP-42/43, `_Index`) reads.
  Under the e2e's default engine role, `POST /attendance/import` answers 500 and u190 test 4 fails; with the engine on the owner
  role it passes. Needs a migration (a logged, granted door for names, like `pii.match_child`), which the builder may not add.
- Not built: "away, and not told" and "parents told" columns (told is read from parent notices, not in the engine's overview yet).
- apps/web/tests/u13 tests 5 fail on `/parent/*` routes outside the menu: not from this ticket.
- tests/test_attendance_import.py is not `ruff format` clean (line 66); left as is.
