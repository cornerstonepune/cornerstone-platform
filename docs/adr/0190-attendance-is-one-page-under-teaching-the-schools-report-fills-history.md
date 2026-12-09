# 0190 — Attendance is one page under Teaching; the school's report fills the history, the register the days it has

Date: 2026-12-08
Goal: none — a screen and an import, proved by `apps/web/tests/u190-attendance.spec.ts` and
`packages/engine/tests/test_attendance_import.py`.
Status: ACCEPTED (Nimish, 8 Dec 2026, project thread: "rather than register page, we should call it like attendance. It
should be there within the teaching part only ... Can we enrich that page ... if I upload like the whole attendance report
of all the children, will we be able to have like a good page that has like an entire analytics around attendance and
everything as well? And again links back to the child." He sent the school's children and staff exports the same day.)
Extends ADR 0166 (the morning register), CP-42/CP-43/CP-50 (the school's attendance report), ADR 0186 (EntityLink).

## Context
The Register (ADR 0166) is one bare table of today's classes. The school's attendance app already exports every child's
days: the "Consolidated Report" sheet of an .xlsx, header on row 5 (Child Name, Date, Day, Program, Total Hours, Hours,
In, In Marked by, Out, Out Marked by, Absent, Absent Marked by, Leave, Leave Marked by). The 8 Dec export: 15,199 rows,
143 children, 139 days (18 May to 8 Dec 2026). Facts read from it:
- A child in daycare has two or three rows a day (the class's program and `Daycare` / `Daycare Gurukul`): 1,287
  child-days. `attendance` keeps one row a child a day, so a daycare row overwrites the class row.
- A day nobody marked has no row (the report's own summary calls them "Not Marked"; about 16 a child).
- "Marked by" is a staff name plus `(QR)` (the gate scan) or `(AT)` (marked by hand).
- No loader reads the file: `/attendance/load` takes rows as JSON and writes at once, with no preview.

## Decision
1. **One page, `/attendance`, line "Attendance" in the rail's Teaching group** (replaces the Register line in Today).
   `/children/register` redirects to `/attendance`. Three tabs: **Today's register** (ADR 0166's marking and office view,
   unchanged), **Overview**, **Children**. A term picker (default: this school year so far) and a class filter.
2. **The report is kept per program.** `attendance`'s key becomes (tenant, child, day, program). The programs that are
   care, not class (`attendance.care_programs`, seeded `["Daycare", "Daycare Gurukul"]`), never count toward a child's
   class attendance; they stay for the daycare pages. A new column `how` keeps `gate` for `(QR)`, `hand` for `(AT)`,
   else null. The staff name is never kept (CP-42).
3. **Import with a dry run first.** `POST /attendance/import {actor, file (base64 .xlsx), dry_run}` reads the
   "Consolidated Report" sheet (the header row is found by its cells, not its number). Dry run writes no attendance (the
   name lookup is still logged, item 3a) and answers:
   rows, rows it would load, children matched, date range, programs with counts, care rows, and the rows not loaded by row
   number, program and reason, never a name. `dry_run: false` loads exactly what the dry run said (a new file clears the dry run), by the existing
   matching (CP-42/43). Coordinators only. The page's "Load attendance report" shows the dry run, then "Load N rows".
   3a. The names are matched inside pii by one door, `pii.match_report_names` (the engine's role may not read
   `pii.child`; the CP-42 loader did, so it only worked as the owner). It takes the report's distinct names with the
   grade of each program and answers child ids per name, logging each child matched ('attendance_match').
   3b. (9 Dec, after the first live load.) A care program has no grade, so a child whose report name differs from the
   record (matched in class by first name in the grade) was refused on every daycare row. A care-program row now takes
   the one child its name matched in a class program; a name with no class match, or two, still loads nothing. Other
   programs never borrow a match. The load writes its rows in one batch (14,411 rows one by one outlasted the site's
   30-second wait, and the page said nothing), the site waits up to 5 minutes for a real load, the button reads
   "Loading…" while it runs, and the result or refusal shows beside the button.
   "Load N rows" sends the file that was checked, kept by the page: React empties a form's file box once its action
   has run, so reading the box again sent no file ("Choose the school's attendance export first", 9 Dec).
4. **A child's day is one mark.** For a child and a school day: the newest register mark when there is one (here and late
   are present; away is absent), else the report's class-program row (present, absent, leave), else unmarked. Late is
   the register's late, or the report's in-time after the program's start (`attendance.start_times`).
5. **Attendance % = present ÷ (present + absent + leave).** Unmarked days are counted and shown on their own, never as
   absences (Nimish, 8 Dec 2026, card: "Leave unmarked days out").
6. **Overview** (code computes every number): one stat strip (school %, today here · away · late, away and not told,
   registers not taken, children under `attendance.watch_pct`, seeded 85); Classes (today's register state, here · away ·
   late, parents told, term %, last 8 weeks by week); By month, each class (%, toned ok ≥ 90, wait ≥ watch_pct, late
   below); Children to watch, each with its reason: under watch_pct; away 3 marked school days running (whether a parent told is shown on Today's register, not here); away on the
   same weekday 3 of the last 6; late 5 of the last 20 marked days; By weekday (whole school).
7. **Children** tab: one table, a row a child: class, %, present, absent, leave, late, unmarked, last away; sortable;
   paged.
8. **Every child and class name is an `EntityLink`** (ADR 0186). A cell of the month grid opens that class filtered to
   the month.
10. **Today's register shows the gate file beside the register** (Nimish, 9 Dec: "but why isn't it updated?" after a
   file that held today). The office view's Classes table gains two columns, "In at the gate" and "Absent in the file":
   per class, the day's report rows in class programs (care programs left out) of its enrolled children, present and
   absent + leave. A tile "in at the gate, from the file" counts the school. They sit beside the register's own Here,
   Away and Late, never folded into them (one fact per column); a class with no register says "Register not taken;
   the gate file shows N in" in the takeaway line. "Away, and not told" stays the register's: a missing check-in is
   never taken as an absence, and the file's absent marks carry no parent's word.
9. **Who sees what**: educators see their classes (ADR 0166's rule); the coordinator and office see the school.
   Analytics read names only through `pii.read_child` (logged), for the children the page draws.

## Not in this decision
- Staff attendance. The staff export is a check-in log only (20 of 28 staff, no absences or leave, most days no
  check-out): it can show arrival times, not attendance %. It belongs to the staff check-in work (ADR 0173), on the
  Staff side.
- Start times for programs other than K2 (CP-50) are still the school's to give; until then those programs show no late
  from the report.

## Consequences
- Migration `20270313090000_attendance_by_program.sql`: key change, `how` column; no new table. Existing rows keep their
  program, so the key change loses nothing.
- `openpyxl` joins the engine's dependencies (reads .xlsx; pure Python).
- The children table's "last seen" (children-reads.ts) must ignore care programs too.
