# 0194 — The console is the one list of children, families and staff

Date: 2026-12-09
Goal: none — proved by the scoreboard sentence `records` (`engine family check records --live`) and tests/test_family_tidy.py; one true record of every child, family and member of staff, with no second list that can disagree
(`engine family check records` passes on live).
Status: ACCEPTED (Nimish, 8 Dec 2026, project thread "Clean up children, family and staff records": "make sure that this
entire database of teachers, children, family, all of this is like proper. There are no duplications, there are no
multiple places from which we are referring to, and this is all like a very clean schema"; 9 Dec card "Build the records
clean-up ticket as planned in the report?" → "Yes, all of it", which includes deleting the unused test children).
Amends ADR 0143 item 6 and the importer rules of ADR 0143. Extends ADR 0157 (a daycare place needs no class).

## Context
A read-only audit of live on 8 Dec (counts only, report: Claude Doc "Children, families and staff: one true list"):
- 133 children with a grade plus 10 daycare-only children = 143, the same as the school's attendance app grade by
  grade and campus by campus. The number is right; the shape is not.
- The 10 daycare-only children are not children: ADR 0143 item 6 left them as `pii.family_exception` lines
  (`daycare_only`), so they cannot be booked, marked or charged, and their 10 families show no child.
- 61 children (all of Playgroup, Nursery and K1 at Neev) have no class: the family import made them and placed them
  in `year_programme`, but no 2026-27 class exists for those grades and campuses, so no `enrolment`. They are missing
  from class pages, the register, class assessments and any matching that reads a child's class.
- A child's grade has three homes: `child.band`, `year_programme.grade_code` (per year) and the class's grade through
  `enrolment`. They already disagree for one child (the attendance app agrees with `year_programme`).
- 266 inactive children (all G2, first-name-only, made 20-21 Sep 2026) are test rows: nothing references them.
- The importer makes a second family for a child it already has when the new row brings a parent phone, and a partial
  file lists every child it does not name as `not_in_file`.

## Decision
1. **The console is the master list.** Children, families, parents and staff are added and changed in the console
   (or by an engine command against it). The children file was a one-time seed. The Fee Tracker and the attendance app
   are checked against the console by name and grade; they never make a person.
2. **A daycare-only child is a child** (reverses ADR 0143 item 6): a `child` row (no `band`), in its family, with a
   `year_programme` row whose `grade_code` is empty and `daycare` true, on a campus. `year_programme.grade_code` may be
   empty only when `daycare` is true. The campus is read from the programme words: "Daycare Gurukul" → Gurukul,
   "Daycare" → Neev (the school's two daycare words; an office move corrects one). Next year's row is the same, set by
   the rule.
3. **A child's grade has one home: `year_programme`** (grade and campus, per year). `enrolment` says which class and
   roll number only. `child.band` is kept equal to this year's programme grade by every writer until a later ticket moves
   its readers and drops it; `engine family check records` fails while any child's three disagree.
4. **Every child with a grade this year is in a class of that grade and campus.** Where none exists the tidy step makes
   one; its section is the campus name and its label "<grade> <campus>" ("K1 Neev", "N Gurukul"), so a grade taught on
   both campuses never has two classes with the same label. Roll numbers continue after the class's highest, children
   in order of first then last name. A child joins or changes class through `move_child`, so each is recorded in
   `change_log` like an office move.
5. **`engine family tidy`** (dry run unless `--apply`; one transaction; prints counts and class labels only; a second
   run changes nothing) does, in order: make each open `daycare_only` exception a child (item 2) and resolve the line;
   make missing classes and enrol every unenrolled graded child (item 4); move a child whose class grade or `band`
   differs from this year's programme into a class of the programme's grade (the move is recorded like an office move);
   delete inactive children that no table references, with their `pii.child` row.
6. **The importer stops drifting**: before making a family it looks for the family of any child the row names (a
   matched child's family wins over a phone); a child is listed `not_in_file` only when the run says `--full`.
7. **`engine family check records`** (one more sentence of slice family-record) fails, with counts only, when any
   active child has no family or no programme this year, a graded child has no open enrolment, the grade homes
   disagree, a `daycare_only` line is open, or an inactive child is referenced by nothing. It also prints, without
   failing on them, active staff with no role.

## Consequences
- The 5 Fee Tracker rows refused on 7-8 Dec are spellings of the 5 live children with no 2026-27 fee line (their grades
  match one for one): they are fixed in the dues file, never by making children.
- Pages that read a child's grade from `band` keep working; the move of readers to `year_programme` is the next ticket.
- Adding a child (with parents to fill in later) on the family page is a separate screen ticket with the Families
  rebuild; this ADR only fixes the record and its doors.
- The two child pages and two family pages stay (Nimish, 8 Dec: no budget to merge now); both read the same rows.
