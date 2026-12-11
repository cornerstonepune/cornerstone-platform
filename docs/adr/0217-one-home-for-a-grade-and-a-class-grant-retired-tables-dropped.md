# 0217 — One home for a child's grade and a person's classes; the retired tables are dropped

Date: 2026-12-11
Status: ACCEPTED (Nimish, 11 Dec 2026 02:59 UTC, decision card in "Make the platform production grade": "Yes, all of it" —
drop `child.band`, `staff.classes` and `staff.subjects`, `register_mark` (0 rows) and the 48 tables in `retired`, each
exported first, each drop after the code that stops reading it is merged; 04:17 UTC: "don't leave anything unresolved").
Goal: none — a clean-up of duplicate homes Nimish approved on a decision card, not a new behaviour
Completes: ADR 0194 item 3 (a child's grade has one home), CP-27 group 4 (the staff list), CP-27 (`retired`).

## Context
Read on live, 11 Dec 2026:
- A child's grade is kept twice: `child.band` and this school year's `year_programme.grade_code` (equal for all 143
  children; the 10 daycare-only children have neither). `child_now` (the view almost every page reads) carries `band`;
  `move_child`, `graph_level_window`, `graph_state_changes` and `pii.parent_care_status` read `child.band` directly;
  the engine's roster, people, importer and family tidy/check write or compare it.
- Who teaches which class is kept twice: `staff.classes`/`staff.subjects` and `staff_role_grant` (equal for all 5
  people who have any). The website reads only the grants (`staff_list`, 20270126110000); the engine's staff commands
  (`engine staff add/classes/load`, `campuses_of` for claims and stock) still read and wrote the columns.
- `year_programme` was filed as office data (`access_table` kind `staff`), so an educator could read no row of it: a grade
  moved there would have gone blank for every educator.
- `retired` holds 48 tables (CP-27 groups 1-3) that nothing reads; ~25 MB with `item_registry_skill` 13 MB.

## Decision
1. **A grade is `year_programme`'s.** `child_grade` (view) is each child's programme in the school year of the school's
   today. `child_now.band` reads it, so every reader of `child_now` is unchanged. The four functions read it; `move_child`
   changes this year's programme row (and refuses a child with none: `no_programme`). `year_programme` stays the
   office's record (ADR 0143 item 7). `child_grade` applies the reader's rules (every view does) and adds
   `my_child_grades()`, which runs as its owner and repeats `child`'s website rule: an educator gets only her own
   classes' children's grades, the office every child's, as `child.band` was read. Then
   `child.band` is dropped.
2. **A person's classes are their grants.** The engine reads the list through `staff_list` and writes a class as a
   dated grant (`class_teacher`, or `subject_educator` per subject), ending a grant no longer said; grants are never
   deleted. `staff_add` no longer touches the columns. Then `staff.classes` and `staff.subjects` are dropped.
3. **`retired` is exported, then dropped.** A `pg_dump` of the schema goes to the engine server (`~/backups/`, never to
   GitHub or a log), its per-table row counts checked against live before the drop.
4. **Two steps each**: a migration that only adds and rewrites (the old columns still there) ships with the code; the drop
   ships in a later merge, after the engine and website running on live no longer name the columns.

## Consequences
- After the school year turns (1 Apr), every page's grade is next year's programme without anyone editing `band`.
- `engine staff classes` now obeys the grant rules (one class teacher a class, D-039): a clash is refused in its words.
- Test fixtures write `year_programme` rows and grants instead of the columns (rows.py, rows.ts, access-fixture.sql).
- Tests rewritten because they wrote a dropped column (old → new): every `insert into child (tenant_id, band)` in the
  engine tests, the proofs and the browser fixtures now inserts the child and, where the grade matters, its programme
  (`rows.a_programme`, `test_fixture.place`); `test_grades` checks `year_programme.grade_code` as a key into `grade`
  in place of `child.band`; `test_family_tidy`: `test_a_band_alone_that_disagrees_is_set_from_the_programme` removed
  (a band can no longer disagree) and the records walk makes a class disagree by changing the programme;
  `test_roster`, CP-13's `test_grade_min` and u166 change the programme where they changed `band`.
- `move_child` no longer reprices a fee: a grade changed on the child's page changes this year's programme only.
  The family page's "change programme" (ADR 0178) is the door that reprices; use it when the fee must follow.
- Step 2 (migration 20270408120000) drops `child.band` (and its key into `grade`), `staff.classes`, `staff.subjects`
  and the `retired` schema. `test_grants_one_source` replays only `staff_list` from 20270126110000; its three backfill
  tests are removed (the backfill read the dropped columns; it ran on live, where grants and columns agreed for all 5
  people on 11 Dec 2026). `bin/prod-bar-sanctity.sql` drops its "child.band disagrees" line (one home cannot disagree);
  `rules.json` loses `child_tenant_id_band_fkey`.
- To read a retired table again: restore `~/backups/retired-2026-12-11.dump` (engine server) into a scratch database
  with `pg_restore`; create the enum `public.eval_type` first.
