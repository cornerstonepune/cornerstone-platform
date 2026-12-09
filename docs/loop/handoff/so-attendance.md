# Handoff: SO-attendance plan (Register becomes Attendance; the school's report fills history)

Date: 2026-12-08. Plan: drawing, ADR 0190, one additive migration, seed config, tests. Nothing on live changes for
people until the build merges; loading the real export into live waits for Nimish's OK.

## Done
- design/wireframes/SO-attendance.html (Overview tab, laptop). Shots: /mnt/project-files/attendance/shots/.
- docs/adr/0190: one page /attendance in Teaching, report kept per program, import with dry run, one day-mark rule,
  % leaves unmarked days out (Nimish card 8 Dec), overview + children tabs, EntityLink.
- supabase/migrations/20270313090000_attendance_by_program.sql: key (tenant, child, day, program), column `how`.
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

## Fix round (builder, 8 Dec 2026, after e02b369eb)
- Names: `_Index` no longer reads `pii.child`; it sends the distinct (name, program) pairs with the program's grade
  (`attendance.program_grades`) to `pii.match_report_names` once, then applies the same rules. `load(..., actor="engine")`; the routes pass `body.actor`.
  u190 test 4 passes with the engine on `app_engine`.
- u190 test 2 ("66.7%", "Away 3 days running", child link) passes.
- Page follows Nimish's rules: no paging (Overview, Children, Today tables show every row; filters stay), tables as wide as their columns,
  no whole-row tint (`tone` off; colour only on percent cells and chips), percent cells toned >= 90 ok, >= watch_pct wait, else late
  (`pct.tsx`), class its own column, numbers right-aligned, a line of the last 8 weeks per class (`Trend`, inline SVG, series colour),
  month grid toned, reason a chip, weekday as ShareBars, purpose line and empty states with "Load attendance report" (coordinators).
- Shots: /mnt/project-files/attendance/shots/built-overview-1440.png, built-children-1440.png, built-overview-phone.png (fake names).

## Blocked / open
- Start times for programs other than K2 (no late from the report until the school gives them).
- Staff export: not this page (ADR 0173's work).
- Child/class links still go through `entity.tsx`. EntityLink is now on main: swap in a follow-up PR (not in this one, to keep it mergeable).
- u13 route-walk tests 5 and 6 fail on `/parent/*` routes outside the menu: they fail the same on origin/main (clean worktree), not from this ticket.

## Polish round (drawing SO-attendance.html)
- Overview strip is five StatTiles: School this term (change vs the previous period of the same length, in pts, omitted when that period has no marks), Today here · away · late, Away and not told, Registers not taken "N of M", Children under watch_pct "N of M". Kit CSS: a value-only tile draws its text as the figure (`.b-stat-v:only-child` in `blocks.css`).
- Classes table gains Today's register (chip "Taken HH:MM" / "Not taken"), Here · away · late, Parents told (chip "N not told" / "all told"). Read by `registerCounts` in `data.ts` from `pii.register_day`: counts only, no name read.
- Children tab: fixed compact column widths, so the table is as wide as its columns (no sideways scroll at 1440); children with no marked day are left out and one line says "N children have no marked day in these dates".

## State 9 Dec
- Split per Nimish ("split it"): plan PR 1290 (plan/so-attendance, tip ec76b09) + this build PR. Main merged in; migrations re-dated to 20270313* so they apply after main's 20270311/20270312. Fresh DB: rules.json unchanged (858 rules), rules/privileges/table-budget/core-budget and attendance engine tests green locally.
- After merge: load the history on live from the page ("Load attendance report", dry run first). This cloud session cannot reach live.

## Load fix (9 Dec, ADR 0190 item 3b, PR 1308)
- First live load: Nimish pressed "Load 14,411 rows"; the site gave up at 30 s and its notice sat above the long table, so nothing seemed to happen (the engine likely finished anyway; upsert makes a repeat safe).
- Fixed: daycare rows follow the child's class match; one batch write (executemany); real load waits 280 s; buttons say Checking…/Loading…; result under the Load button.
- After merge: Nimish loads the file once more; then check Overview spans May-Dec.
- 9 Dec 04:06: second try failed with "Choose the school's attendance export first": React empties the file box after the check action, so Load sent no file. PR 1311 keeps the checked file in state. The remaining 653 daycare rows belong to the 10 daycare-only children (care-only names in the export), whom the records thread is creating on live; after that, a fresh check should load them.
- 9 Dec 06:51: Nimish asked why Today's register stayed at 0 after loading a file with today. ADR 0190 item 10: office view shows 'In at the gate' and 'Absent in the file' per class plus a tile; 'Away, not told' stays the register's. u190 7/7 locally.
- 9 Dec 07:06: Nimish: Overview too wide. Cause: DataTable gives width-less columns 18rem, so the month grid scrolled sideways and hid Nov/Dec. Fixed widths on every column, months merged into Classes, watch list + weekdays side by side (scrollWidth 1440). Shots /mnt/project-files/attendance/shots/{before,after}-overview-1440.png.
