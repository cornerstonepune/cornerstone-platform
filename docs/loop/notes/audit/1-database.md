# Audit lane 1: the database

Date: 2026-12-04. Read-only. Live database queried with SELECT only (project ruznbyngtfjsaymuylhm). No `pii` values read, counts and column names only. Code usage came from regex over `packages/engine/engine` and `apps/web` (non-test files), after a graphify query. "Engine" and "web" below name the first file found; a "none" means no non-test file matched a `from/join/into/update <table>` or `.from('<table>')` pattern, so a table touched only through a database function would show as none (checked by hand where it mattered).

Verified counts: public 84 tables, pii 4, attic 1, retired 48 (retired not listed here). Plus 27 views and 59 functions in public. 187 migration files. Every table has RLS on, a primary key, and a row in `access_table`. All but `tenant` and `access_table` carry `tenant_id`.

## 0. The short version, worst first

1. **No parent or guardian exists anywhere.** No table, no column, no role. `consent.given_by` is free text. `parent_note` has 42 rows, none sent (`sent_at` null on all 42, `channel` null on all 42). Parent report, parent login, parent contact cannot be built on today's schema. (missing)
2. **Two skill vocabularies, joined by a thin bridge.** `skill` (155 rows, the ladder items and sheets use) and `registry_skill` (244, the one evidence, `child_skill_state`, activities and objectives use). The bridge `skill_registry_link` has 61 rows, covering 46 skills and only 13 of 244 registry skills. `child_skill_state.skill_code` points at registry, `item.rung_code` points at skill. A child's marked paper cannot reliably update the same skill the picture shows. (duplicated / half-built)
3. **266 of 338 children are ghosts.** All G2, all `active=false`, no enrolment, and zero rows in evidence, sheets, attendance, state, prescription, reads. Real roll is 72 active children, each with exactly one open enrolment. Someone loaded a roster that nothing uses. (built-not-used)
4. **Staff names and emails sit outside the `pii` schema**, against the repo's own rule. `approval.by` holds emails (531 rows) and personal names (Nimish 150, Neha Sharma 12, Achal 16). `item_result.confirmed_by` holds emails on 1,562 rows. `approval.by` also holds "engine (...)" and "postgres". (inconsistent)
5. **"Who did it" is free text almost everywhere** (about 25 columns named `*_by`, `actor`, `reporter`, `given_by`). Only a few are real staff foreign keys. Values include "cloud session l...", "CP-27 group 4: ...", "migration 20270...", uuids, emails, names. You cannot answer "what did this person approve" reliably. (unlinked)
6. **Decisions live in at least 12 places.** `approval` (8,666 rows, target is free text in four shapes) plus `sheet_instance.approved_by`, `parent_note.approved_by`, `skill.ratified_by/taught_by/level_band_by`, `skill_level.confirmed_by`, `skill_prerequisite.confirmed_by`, `activity_observation.confirmed_by`, `item_result.confirmed_by`, `evidence_event.confirmed_by`, `eval_case.confirmed_by`, `curriculum_proposal.verdict/status`, `pii.note_claim.decision`, `consent.decision`. 391 sheets carry `approved_by` while `approval` holds 534 "sheet approved" rows. (duplicated)
7. **Subjects have two vocabularies.** `subject` table codes are `NUM, ENG, HIN...`. `session` and `timetable_rule` use lowercase words (`math, english, rhymes, pe`). 583 of 1,148 sessions and 74 of 231 rules point at no subject row. `learning_objective.subject` is a third free-text copy and differs from `subject_code` on 3,417 of 3,427 rows. (unlinked / duplicated)
8. **The school-day-to-learning chain is cut.** `activity_observation` 22 rows, 0 linked from `evidence_event.observation_id` (0 of 2,218). `pii.educator_note` 0 rows, `note_claim` 0. `session.lo_code` filled on 0 of 1,148 rows, `activity_code` on 21. `skill.lo_code` null on all 155; `learning_objective.topic_code` null on all 3,427. (half-built)

Also: no campus on `child`, `period`, `grade`, `config`; a staff member has one campus and one role code; attendance covers 19 children only; `staff.classes` and `staff.subjects` arrays duplicate `staff_role_grant`.

---

## 1. Every working table

Domain key: P people/spine, C curriculum, A assessment, D day/timetable, O operations, S system.
"Out" = tables it points to (excluding `tenant`). "In" = how many other tables point at it. E = engine file, W = web file.

| Table | Purpose | Dom | Rows | Out | In | E (engine) | W (web) |
|---|---|---|---|---|---|---|---|
| tenant | the school organisation | P | 1 | none | 0 (all via tenant_id) | w3_read/legacy.py | lib/password-links.ts |
| campus | a site (Gurukul, Neev) | P | 2 | none | 5 | core/money_claims.py | lib/stock-data.ts |
| academic_year | 2026-27 | P | 1 | none | 2 | w3_read/staff_grants.py | app/(app)/timetable/fortnight-view.tsx |
| grade | PG..G10 plus rules (secure days, min adults) | P | 14 | none | 11 | core/references.py | lib/queries.ts |
| school_class | a class in a year and campus (K1A..G4A) | P | 6 | academic_year, campus, grade | 9 | w3_read/today_school.py | app/(app)/growth/[id]/page.tsx |
| child | the app-side child (id, band, active, no name) | P | 338 | grade | 15 | w3_read/today_school.py | lib/queries-coordinator.ts |
| pii.child | name, birthday, languages | P | 338 | child | 0 | none found (via db functions; web blocked by design) | none |
| enrolment | child in class with dates and roll no | P | 73 | child, school_class | 0 | w3_read/today_school.py | lib/queries-coordinator.ts |
| staff | the app-side staff (campus, role_code, classes[], subjects[]) | P | 9 | campus, role | 16 | w3_read/k2_picture_reads.py | lib/github.ts |
| pii.staff | name, email, phone, password hash | P | 9 | staff | 0 | none found | none |
| role | 15 role definitions with scope and access group | P | 15 | none | 2 | w3_read/staff_grants.py | lib/queries-coordinator.ts |
| staff_role_grant | who holds which role, for which class/subject/child, dates | P | 19 | child, role, school_class, staff, subject | 0 | w3_read/k2_picture_reads.py | lib/queries-coordinator.ts |
| consent | child data-consent decisions | P | 0 | child | 0 | w3_read/today_school.py | none |
| attendance | one row a child a day | P | 1,809 | child | 0 | core/attendance.py | lib/children-reads.ts |
| framework | external and school frameworks (NCF, NCERT, Cambridge, CS-*) | C | 8 | none | 1 | core/cambridge_words.py | lib/objective-chain.ts |
| framework_statement | printed statements of each framework | C | 3,126 | framework | 2 | w3_read/chain_picture.py | lib/objective-chain.ts |
| objective_statement | links a learning objective to a framework statement | C | 3,573 | framework_statement, learning_objective | 0 | w3_read/chain_picture.py | lib/objective-chain.ts |
| subject | 13 subjects (NUM, ENG...) | C | 13 | none | 4 | w3_read/staff_grants.py | app/(app)/timetable/fortnight-view.tsx |
| topic | topic inside a subject | C | 14 | subject | 2 | core/topics.py | app/(app)/topic-actions.ts |
| learning_objective | the school's learning objectives | C | 3,427 | grade, subject, topic | 5 | w3_read/chain_picture.py | lib/objective-chain.ts |
| learning_objective_skill | LO to registry skill link | C | 4,114 | curriculum_proposal, learning_objective, registry_skill | 0 | core/loaders.py | lib/objective-chain.ts |
| registry_skill | the registry of skills with milestones (NUM.OPS.01) | C | 244 | none | 8 | w3_read/k2_picture_reads.py | app/(app)/setup/skill-sets/[code]/page.tsx |
| skill | the assessable skill with four levels | C | 155 | grade, learning_objective, topic | 5 | w3_read/legacy.py | app/(app)/skill-sets/[code]/actions.ts |
| skill_level | one skill at one difficulty | C | 614 | difficulty, grade, skill | 2 | core/references.py | lib/workflows.ts |
| skill_level_question_type | which question types a level uses | C | 1,227 | question_type, skill_level | 0 | core/english.py | lib/queries-skills.ts |
| skill_prerequisite | skill A before skill B (two parallel key sets) | C | 282 | registry_skill, skill, staff | 0 | core/topics.py | none |
| skill_registry_link | bridge skill to registry skill | C | 61 | registry_skill, skill | 0 | checks/links.py | none |
| skill_profile_group | skill to framework statement grouping (M7) | C | 244 | curriculum_proposal, framework_statement, registry_skill, staff | 0 | none (tests and rules.json only) | none |
| activity | the teaching activity | C | 3,921 | grade, subject | 7 | w3_read/today_school.py | app/(app)/notes/peek.ts |
| activity_objective | activity to LO | C | 2,669 | activity, curriculum_proposal, learning_objective | 0 | w3_read/chain_picture.py | lib/objective-chain.ts |
| activity_skill | activity to registry skill | C | 4,463 | activity, curriculum_proposal, registry_skill | 0 | w3_read/voice_confirm.py | lib/detail-trail.ts |
| activity_material | activity to material | C | 1,242 | activity, curriculum_proposal, material_item | 0 | w3_read/today_school.py | lib/activity-edit.ts |
| report_item | report-card line to registry skill | C | 885 | grade, registry_skill | 0 | core/loaders.py (load only) | none |
| curriculum_version | published curriculum number | C | 1 | none | 4 | w1_bank/map_ledger.py | none |
| curriculum_proposal | machine and person proposals awaiting review | C | 11,725 | curriculum_version, staff | 7 | checks/chain.py | lib/lessons-to-confirm.ts |
| case_dimension | mistake-taxonomy dimensions | C | 69 | none | 0 | core/loaders.py | none |
| taxonomy_case | mistake-taxonomy cases | C | 522 | none | 0 | w3_read/legacy.py | lib/queries-taxonomy.ts |
| misconception | named mistakes | C | 486 | curriculum_proposal, registry_skill | 1 | core/mistake_names.py | lib/queries-skills.ts |
| skill_mistake | skill to mistake | C | 1,128 | misconception, skill | 0 | checks/audit.py | lib/queries-skills.ts |
| question_type | kinds of question | A | 89 | none | 2 | core/english.py | lib/queries-skills.ts |
| prompt | prompts as rows | A | 107 | none | 1 | w3_read/cli_read.py | none |
| item | a question in the bank | A | 51,635 | difficulty, prompt, skill | 2 | w3_read/stencil.py | lib/own-box.ts |
| item_exposure | which child saw which item which week | A | 3,723 | child, item | 0 | w3_read/copies.py | lib/queries-bank.ts |
| passage, rubric, english_sample | English reading passages, rubrics, samples | A | 253 / 7 / 2,499 | (sample: passage, question_type, rubric, skill_level) | 1/1/0 | core/english.py | lib/queries-skills.ts (sample: none) |
| difficulty | Easy / Medium / Hard / Advance | A | 4 | none | 6 | core/vocabulary.py | lib/queries-skills.ts |
| level_rule | band to level to rung codes (old ladder) | A | 12 | grade | 0 | core/references.py | none |
| sheet_template | a paper design (per child or general) | A | 8,266 | child, difficulty, grade | 1 | w3_read/stencil.py | lib/queries-todo.ts |
| sheet_instance | a printed QR copy for a child | A | 530 | child, sheet_template | 2 | w3_read/stencil.py | app/(app)/worksheets/[qr]/page.tsx |
| prescription | why this child got this paper | A | 5 | child, difficulty, sheet_instance | 0 | checks/scenarios_graph.py | app/(app)/children/assessments/[key]/actions.ts |
| capture | a scanned file | A | 1,071 | sheet_instance, staff | 2 | w3_read/stencil.py | app/(app)/growth/actions.ts |
| item_result | one answer read from a capture | A | 13,483 | capture, curriculum_version, item | 2 | w3_read/stencil.py | .../[roll]/mark-action.ts |
| read_correction | human correction of a read | A | 1,766 | capture, child, item_result | 0 | w3_read/second_reader.py | .../[roll]/mark-action.ts |
| evidence_event | every signal about a child on a skill (append-only) | A | 2,218 | activity_observation, child, curriculum_version, item_result, registry_skill | 0 | w3_read/child_history.py | lib/queries-week-note.ts |
| child_skill_state | the picture: state per child per skill | A | 301 | child, child_state, difficulty, grade | 0 | w3_read/legacy.py | lib/children-reads.ts |
| child_state | lookup of the 7 state words and colours | A | 7 | none | 1 | w3_read/k2_picture_reads.py | lib/children-reads.ts |
| eval_case | gold cases for scoring the bank | A | 34 | child, difficulty | 0 | w3_read/gold.py | lib/question-review.ts |
| activity_observation | educator's per-child note on an activity (append-only) | A | 22 | activity, child, curriculum_version, pii.educator_note, school_class, staff | 1 | w3_read/child_history.py | app/(app)/notes/note-panel.tsx |
| pii.educator_note | voice note, audio key, transcript | A | 0 | school_class, session, staff | 2 | w3_read/voice_confirm.py | none (blocked by design) |
| pii.note_claim | claims drawn from a note | A | 0 | pii.educator_note, staff | 0 | w3_read/voice_confirm.py | none |
| parent_note | weekly line-by-line parent report | A | 42 | child | 0 | w4_close/parent_report.py | lib/queries-today.ts |
| approval | generic sign-off log (append-only) | S | 8,666 | none | 0 | w3_read/today_school.py | app/(app)/skill-sets/[code]/actions.ts |
| period | bell periods per grade | D | 41 | grade | 2 | w2_print/tt_delayed.py | app/(app)/timetable/fortnight-view.tsx |
| school_day | a calendar day per campus (working/holiday) | D | 80 | campus | 1 | w3_read/today_school.py | app/(app)/timetable/plan-panel.tsx |
| fortnight | two-week planning block | D | 8 | academic_year | 2 | w3_read/today_school.py | app/(app)/timetable/fortnight-view.tsx |
| plan_entry | planned line for a class in a fortnight | D | 423 | activity, fortnight, school_class | 1 | w3_read/today_school.py | lib/timetable-ui.ts |
| timetable_rule | rules the solver obeys | D | 231 | period, school_class, staff | 0 | w2_print/tt_live.py | lib/timetable-palette.ts |
| timetable_run | a solver run | D | 0 | fortnight, school_class | 0 | w3_read/today_school.py | app/(app)/timetable/fortnight-view.tsx |
| session | one lesson in a class on a day | D | 1,148 | activity, learning_objective, period, plan_entry, school_class, school_day, staff | 1 | w3_read/today_school.py | app/(app)/timetable/plan-panel.tsx |
| material_item | catalogue of materials | O | 421 | curriculum_proposal, staff | 3 | core/stock_arrived.py | lib/teaching.ts |
| materials_list | materials list for a class and period | O | 1 | school_class | 1 | w3_read/today_school.py | none |
| materials_line | a line on that list | O | 0 | activity, material_item, materials_list | 0 | w3_read/today_school.py | none |
| stock_move | stock ledger (append-only) | O | 0 | campus, expense, material_item, staff | 0 | core/stock_arrived.py | none |
| expense | staff expense claims | O | 0 | campus, staff | 1 | core/money_claims.py | none |
| ask | open questions put to roles | O | 30 | none | 0 | core/asks.py | app/(app)/setup/curriculum/actions.ts |
| staff_note | staff feedback/bug reports (not notes about children) | O | 0 | none | 0 | w3_read/feedback_shot.py | lib/feedback.ts |
| config | key/value settings | S | 281 | none | 0 | w3_read/voice_confirm.py | app/(app)/setup/classes/actions.ts |
| data_register | list of what data is kept, why, who sees | S | 9 | none | 0 | core/register.py | none |
| access_table | which table is school-wide or child data | S | 88 | none | 0 | none (tests, rules.json) | none |
| access_reach | which group reaches which kind | S | 30 | none | 0 | none (tests, rules.json) | none |
| access_log | who looked at which child | S | 125,768 | none (child_id has no FK) | 0 | w3_read/legacy.py | none |
| change_log | before/after of edits | S | 21,783 | staff | 0 | w3_read/keys.py | app/(app)/skill-sets/[code]/actions.ts |
| flow_run | workflow runs with token and cost | S | 9,267 | staff | 0 | w3_read/cli_file.py | lib/queries-card.ts |
| web_error | website error log | S | 154 | none | 0 | checks/watch.py | lib/web-errors.ts |
| sign_in_failure | failed log-ins | S | 32 | none | 0 | none | lib/auth.ts |
| password_ask | password reset requests | S | 10 | none | 0 | none | lib/password-links.ts |
| password_link | reset links | S | 12 | none | 0 | checks/watch.py | lib/password-links.ts |

Note: `passage`, `rubric`, `english_sample` share one row above to save space; their row counts are 253, 7, 2,499. Total public tables: 84; pii: 4 (child, staff, educator_note, note_claim). `attic.item_placement` (368 rows) is a parked old table, nothing reads it.

## 2. Tables by code touch and by links

**No application code touches them (only tests, JSON rules, or nothing):**
- `skill_profile_group` (244 rows): migration `20270219090000_skill_profile_group.sql`, only `packages/engine/tests/profile_rows.py` and `checks/rules.json`. Built, not used. M7 is "in progress" so this may be on its way.
- `access_table` (88), `access_reach` (30): only tests and `rules.json`. They are probably read by database functions and policies (not verified), so this is a "built, runs inside the database" case.
- `sign_in_failure`, `password_ask`: web only. No engine use, fine.
- `report_item` (885): loaded by `core/loaders.py`, read by nothing else. Loaded, never read. (built-not-used)
- `level_rule` (12): only `core/references.py` loads it. Old ladder leftover. (built-not-used)
- `skill_registry_link` (61): only `checks/links.py` audits it. The web never reads the bridge. Nothing in the runtime path uses it to move evidence between the two skill lists. (half-built)

**Code touches them, but they have no rows:** `consent`, `expense`, `stock_move`, `materials_line`, `timetable_run`, `staff_note`, `pii.educator_note`, `pii.note_claim`. Also nearly empty: `prescription` 5, `curriculum_version` 1, `materials_list` 1, `child_state` 7 (a lookup, fine). `consent` is the serious one: the privacy promise has no recorded consent for any of 72 active children (and `consent_now` view therefore returns nothing).

**Tables with no links in or out (besides tenant):** access_log, access_reach, access_table, approval, ask, case_dimension, config, data_register, password_ask, password_link, sign_in_failure, staff_note, taxonomy_case, web_error, tenant. For the log tables that is fine. For `approval` it is the problem: 8,666 decisions refer to their subject only through free text `kind` + `target`. For `taxonomy_case` and `case_dimension`: the mistake taxonomy is attached to items through a text `taxonomy` column and `skill`/`item` columns with no FK (the engine matches by value).

**Dead ends nobody reads:** `attic.item_placement` 368 rows.

## 3. Duplication (judged from columns)

| Pair | Verdict | Evidence |
|---|---|---|
| parent_note / staff_note / pii.educator_note / activity_observation | **Not duplicates; badly named.** Four different things. `parent_note` = report to parents (child, week, lines jsonb). `staff_note` = bug/feedback from staff to the developers (kind, doing, happened, how_often, browser, issue_number). `educator_note` = a voice recording and transcript (audio_key, transcript). `activity_observation` = one structured outcome per child per activity (outcome, expected_level, reached_level). The only link: `activity_observation.note_id` points at `educator_note`, 0 of 22 filled. `staff_note` is the trap: in a school, "staff note" sounds like a note about a person. Rename. (inconsistent) |
| child_state / child_skill_state | **Not duplicated; confusing name.** `child_state` is a 7-row lookup of state words and colours. `child_skill_state` is the fact (301 rows). Its `state` has a real FK to the lookup. Name the lookup `skill_state`. Separately the view `child_level_state` and `child_now` also exist. (inconsistent) |
| framework_statement / objective_statement / learning_objective | **Not duplicates.** Outside statements (3,126), the school's objectives (3,427), and a join table (3,573). One real overlap: the school's own words are held twice, as `framework_statement` rows for frameworks `CS-PROGRESSION` (220) and `CS-PROFILE` (85), and as `learning_objective` rows with source "school" (64). Also LOs: 834 of 3,427 are `retired=true` (a soft delete kept in the main table). |
| registry_skill / skill | **Real duplication.** Both are "a skill a child can have". `registry_skill`: code, domain, strand, pillar, ncf, milestones; 244 rows; used by evidence, state, activity_skill, learning_objective_skill, misconception, report_item, skill_profile_group. `skill`: code, rung_code, level_band, level_approved, question_kinds, registry_codes[]; 155 rows (46 ratified, 109 draft, 33 taught); used by item, skill_level, skill_mistake. Bridge: `skill_registry_link` 61 rows, plus `skill.registry_codes` array that repeats the same 46 links (two copies of one fact). `skill_prerequisite` carries four FKs, a registry pair and a skill pair, to cope. |
| approval vs other decision tables | **Real duplication.** See finding 6. `approval` is a generic log whose `target` is a uuid for `sheet`, `item`, `parent_note`, a name like "ADD.1D1D Advance" for `skill_level`, and the word "ARRAY" for `question_type` (74 rows with a literal "ARRAY" target; a bug). Its `kind` has no table behind it (the `approval_kind` table sits in `retired`). 7,728 of 8,666 rows are "item retire" by "engine (step...)", a machine action stored as an approval. |
| activity.steps / steps_list, thinking / thinking_doc | Same content as text and as jsonb in one table. (duplicated) |
| activity.materials (text) vs activity_material (1,242 rows) | Materials held as a text blob and as rows. (duplicated) |
| activity.level_0..level_3 (4 text columns) vs skill_level (614) | Level text on the activity AND levels on the skill. (duplicated, different owner) |
| staff.classes[] / staff.subjects[] / staff.role_code vs staff_role_grant | Same fact twice: 5 staff have `classes` filled and 1 staff row has a `role_code` with no matching grant row. Two sources of truth for "who teaches what". (duplicated) |
| skill.registry_codes[] vs skill_registry_link | Same 46 links, two homes. |
| learning_objective.subject (text) vs subject_code | `subject` differs from `subject_code` on 3,417 of 3,427 rows. `topic_code` is null on all 3,427. |
| learning_objective.band + also_bands[], activity.band + also_bands[] | band is text pointing at `grade.code`; `also_bands` arrays have no FK. |
| sheet_template (8,266, with child_id) vs sheet_instance (530) | A template per child per paper plus a printed instance. 1,866 templates carry `skill_set_code` values (ADD.2D.REG, SUB.2D.EXCH...) that match no row in `skill`. The old "skill set" names survived the rename to `skill`. (unlinked) |
| curriculum_version.skills (jsonb snapshot) | A full copy of skills at publish time inside one row. By design, but it is a second skill store. |
| change_log vs updated_at/triggers | change_log keeps before/after jsonb for edits; most tables also keep `updated_at`. Fine, by design. |

## 4. Spine soundness

**How it is modelled.** `tenant` → `campus` (2: Gurukul, Neev) and `academic_year` (1: 2026-27, 1 Apr to 31 Mar). `school_class` = campus + year + grade + section (unique), 6 rows, all at Gurukul, all in 2026-27. `child` = id, `band`, `active` and nothing else. Name, birthday, languages are in `pii.child`. `enrolment` = child + class + from/to dates + roll no; unique indexes allow one open enrolment per child and one open roll number per class. `staff` = id, campus_id, role_code, classes[], subjects[], active. Roles: `role` (15 rows, scope text, `access_group`). Time-bound grants: `staff_role_grant` (19; fields for class, subject, child, valid_from/to). Of the 19 grants, none uses `child_id`, so the child-scoped roles (mentor, special_educator) are defined and never granted.

**Why 265 (really 266) of 338 children have no enrolment.** They are 266 children in band G2 with `active=false`. Active children are 72, each with exactly one open enrolment; 72 distinct children across 73 enrolment rows (one closed). The 266 are not referenced by any other table: zero rows in evidence_event, sheet_instance, sheet_template, attendance, child_skill_state, prescription, read_correction, item_exposure, eval_case. The G2 class has 11 enrolled; the other G2 children look like a bulk-loaded roll that was never activated. (A different count than the brief's 265: the live figure is 266 no-enrolment children; the 73rd enrolment row is a closed enrolment.) The schema allows this; nothing says what an inactive, unenrolled child is (alumnus, applicant, test data, left?). Whatever they are, `child` has no status other than a boolean.

**Does a new academic year work without schema change?** Yes for classes and enrolment: insert an `academic_year`, new `school_class` rows (label unique per year), close old enrolments with `to_date`, open new ones. `fortnight` is per year. Problems: (a) `child.band` is a plain column that must be edited by hand each year; it equals the class grade today (0 mismatches) but nothing keeps it right. (b) `period` has `valid_from/valid_to` but is per grade, not per year or campus. (c) `staff_role_grant` holds `school_class_id` so grants naturally expire with a class, fine. (d) `child_skill_state` has no year column; the picture rolls on, which is probably intended. (e) `grade` carries pass-rule numbers (secure_days, recheck_days, min_adults) tenant-wide, not per year.

**Does a second campus work?** Partly. Classes, school days, expenses and stock carry `campus_id`, so Neev can have its own classes. Neev has 0 classes, 0 staff, 0 days today. Against it: `staff.campus_id` is a single value (a floating educator or a coordinator across both sites cannot be modelled except through class-scoped grants); `child` has no campus (derived through enrolment only); `period`, `grade`, `config`, `attendance`, `consent`, `item`, `skill` have none (fine for curriculum, wrong for periods and attendance); `attendance.program` is free text ("K2", "Grade 3", "Daycare", "Daycare Gurukul") and "Daycare" is not a class at all. `timetable`: `period` rows are per grade with no campus, so two campuses with different bells cannot be told apart.

**Where a parent or guardian exists.** Nowhere. Searched all 88 tables' columns and the migrations for "guardian": none. The only place a parent is mentioned: `parent_note` (a note TO parents, keyed by child) and `consent.given_by` (text). No parent record, no contact, no relationship, no login, no language preference, no pickup list. (missing)

**Roles.** `role.scope` is text with values campus/class/class_subject/child; `access_group` is text; `may_grant` is an array of role codes with no FK. 15 roles include `class_teacher` while the school's word is "educator" (the repo's own rule: "educator, never teacher"), `educator`, `subject_educator`, `cover_educator`, `specialist`, `assistant`. `staff.role_code` and `staff_role_grant.role_code` both exist: a person has a primary role and grants. Only 3 coordinators, 5 educators, 1 founder exist as staff; `head`, `deputy_coordinator`, `ops`, `curriculum_team` hold 1 grant (head) or none.

## 5. Missing links and structured data in free text

Columns holding an id or code with no foreign key (checked by catalog query; orphan counts from live rows):

| Column | Should point at | Live evidence |
|---|---|---|
| child_skill_state.skill_code | registry_skill (0 orphans) but no FK; rung_code → skill.rung_code no FK | 301 rows, 0 orphans today, nothing enforces |
| eval_case.skill_code | skill or registry_skill | 7 of 34 match neither |
| session.subject_code, timetable_rule.subject_code | subject.code | 583 and 74 orphans (lowercase vocabulary) |
| curriculum_proposal.subject_code, prompt.subject, passage.grade, learning_objective.subject | subject / grade | no FK |
| prescription.skill_set_code, sheet_template.skill_set_code, item.skill_set_code | skill.code | 5 of 5, 1,866 of 8,266, 0 of 51,635 orphan |
| activity_observation.session_id, confirmation_id | session; confirmation_id points at a table that is retired (`class_card_confirmation`) | session_id: FK missing though 22 rows resolve |
| access_log.child_id | child | no FK, 0 orphans; by design if a child can be deleted, undocumented |
| plan_entry.week_code, timetable_rule.week_code, fortnight.state | a week/state lookup | free text |
| approval.target | the thing approved | free text, four shapes (uuid, name, "ARRAY") |
| all `*_by` columns (about 25) | staff.id | text (see finding 5) |
| evidence_event.misconception_codes[], item_result.misconception_codes[], read_correction.misconception_codes[], skill.misconception_codes[], prescription.misconception_targets[] | misconception (key is (code, op)) | arrays, no FK possible |
| level_rule.rung_codes[], prescription.rung_codes[], rubric.skill_codes[], role.may_grant[] | skill / role | arrays of codes |
| framework_statement.parent_code, supersedes, level_code | framework_statement / a level list | text, no FK |
| capture.drive_file_id, expense.receipt_key, pii.educator_note.audio_key | files | text keys, by design |
| change_log.row_id | any row | text, by design |
| curriculum_proposal.run_id | a run table | uuid with nothing behind it |
| child.band, learning_objective.band, activity.band, sheet_template.band, report_item.band | grade.code | FK exists but the column is called "band" while skill/class use "grade" or "grade_code" |

Structured data kept as JSON or text where a table would serve: `school_class.taught` (jsonb; what a class is taught, with `20261110090000_a_topic_is_taught_class_by_class.sql` and `20261113090000_a_class_is_taught_skill_by_skill.sql`), `skill.level_band / level_approved / difficulty / question_kinds` (four jsonb on one row), `curriculum_version.skills` (whole-ladder snapshot), `parent_note.lines` (the report itself as a jsonb array, `parent_note.body` also kept), `item_result.named_mistakes`, `sheet_instance.key`, `capture.page_choices / page_prints`, `registry_skill.milestones`, `eval_case.detail`, `config.value`, `staff.classes/subjects` arrays.

## 6. Consistency review

- **IDs.** uuid primary keys on 77 tables; 11 use natural composite keys (role, activity_objective, activity_skill, activity_material, learning_objective_skill, objective_statement, skill_profile_group, material_item, access_reach, access_table). Cross-table links on curriculum are `(tenant_id, code)` text pairs; on people and assessment they are uuids. Two styles in one database. `approval.seq` and `stock_move.seq` use bigint sequences.
- **Timestamps.** Most tables have `created_at` and `updated_at` with a `touch_updated_at` trigger. Exceptions: `change_log` and `stock_move` use a single `at`; `timetable_run` has `created_at` only; `access_log` has `occurred_at`, `created_at` and `updated_at` on an append-only log. Append-only tables (`evidence_event`, `approval`, `change_log`, `stock_move`, `activity_observation`) all have a before-update trigger that blocks edits (confirmed from trigger names), yet carry `updated_at` columns that cannot change.
- **Tenant and campus.** `tenant_id` on every table but `tenant` and `access_table`. One tenant exists, so it costs a column on 86 tables and a composite FK on most. `campus_id` on only 5 tables: staff, school_class, school_day, expense, stock_move.
- **Naming.** Leftovers of renames: `rung_code` still on skill, evidence_event, child_skill_state; `rung_codes` on level_rule, prescription; `skill_set_code` on item, prescription, sheet_template, while the table is `skill`. `band` vs `grade`. `staff_note` vs `educator_note` vs `parent_note`. `child_state` vs `child_skill_state`. Role `class_teacher` against the school word "educator". `session` is the lesson, but is also a common web word. `approval` column named `by`, `read_correction` column named `by` (reserved-word style).
- **Access rows.** Every table is in `access_table` (88 of 88; no table missing), with `data_class` `school_wide` (63) or `child_data` (25). Good.
- **Soft delete.** `learning_objective.retired` (834 rows retired in the live table), `skill.status`, `sheet_instance.replaced_by`, `capture.superseded_by`, `item.corrected_from`. Four different ways to say "not current".
- **Retired and attic schemas.** 48 tables in `retired`, 1 in `attic`. Migrations use schema moves for deletion. Fine, but the `retired` schema is a second database inside this one.
- **Pii rule broken by data.** Emails and names in `approval.by`, `item_result.confirmed_by` (1,562 emails), `access_log.actor`, `change_log`? (not checked), `staff_note.reporter`. Rule in CLAUDE.md says names live only in `pii`.
- **Open enrolment checks.** Good: unique open enrolment per child and per roll in class, date check, roll_no format. Missing: nothing stops enrolling a child in a class whose grade differs from `child.band`.
- **Table budget.** `supabase/table-budget.json` says 87; live is 88 working tables (84 + 4). Either the test excludes one or the budget is off by one (unverified which).

## 7. PROJECT.md §3 against the live database

| PROJECT.md says | Live says |
|---|---|
| "87 tables in all" | 84 public + 4 pii = 88 (budget file says 87) |
| "dumped from the 183 migrations" | 187 migration files in `supabase/migrations` |
| "~3,915 activities live" | 3,921 |
| `evidence_event` → child, skill | FK is to `registry_skill`, not `skill`; `activity_observation` and `item_result` also |
| `child_skill_state` → child, skill; "rebuilt nightly (not yet on live, #557)" | FKs to child, child_state, difficulty, grade; `skill_code` has no FK (matches `registry_skill`, 0 matches in `skill`); 301 rows live for 28 children |
| "item → skill_level" | `item` points at `skill` (tenant, rung_code) and `prompt`, `difficulty`; not `skill_level` |
| "period → school_class" | `period` points at `grade`; `timetable_rule` is the one that links period and class |
| `consent` listed with "people's sign-offs" | 0 rows; 'consent_now' view exists |
| "child → enrolment → school_class" "who is in which class" | true for 72 of 338 children; 266 have no enrolment |
| `approval` "append-only; no approve-all" | append-only yes; 7,728 of 8,666 rows are machine "item retire" rows, not people's sign-offs |
| `report_item` "people's sign-offs and reports" | it is a report-card line list (885 rows), loaded and not read |
| entities not in the table at all | attendance, framework (3 tables), activity_observation, curriculum_proposal/version, ask, case_dimension, taxonomy_case, skill_profile_group, school_day, password_*, sign_in_failure, plan_entry |
| `db/schema.sql` is the source of truth | exists; not diffed against live in this audit (unverified) |
| "app tables carry child_id" | true; `access_log.child_id` has no FK |
| "every table has an access_table row and policies" | confirmed: 88 of 88, RLS on every table |
| no mention of parent/guardian | none in schema either |

## 8. Classified gaps

| Gap | Class |
|---|---|
| Parent / guardian / contact / consent per child | missing |
| `consent` has 0 rows for 72 active children | built-not-used |
| Child status beyond `active` (applicant, left, alumnus) | missing |
| 266 unenrolled inactive children | built-not-used |
| `skill` vs `registry_skill` and the bridge | duplicated |
| `skill_registry_link` + `skill.registry_codes[]` | duplicated |
| `skill.lo_code` null on 155; `learning_objective.topic_code` null on 3,427; `session.lo_code` null on 1,148 | half-built |
| `evidence_event.observation_id` never filled; `activity_observation.note_id` never filled | half-built |
| `skill_profile_group` 244 rows, no code reads it | built-not-used |
| `report_item`, `level_rule` | built-not-used |
| session and timetable subject codes vs `subject` | unlinked |
| `*_by` free text everywhere; staff emails/names outside `pii` | unlinked / inconsistent |
| `approval.target` free text, 74 rows with literal "ARRAY" | unlinked |
| Decisions in 12 places | duplicated |
| `staff.classes/subjects` vs `staff_role_grant` | duplicated |
| `activity` text vs `activity_material`, steps text vs jsonb, level_0..3 vs `skill_level` | duplicated |
| `sheet_template.skill_set_code` 1,866 orphan values | unlinked |
| staff in one campus only; `child`, `period`, `attendance` without campus | half-built |
| `attendance.program` free text; only 19 children covered | unlinked / half-built |
| Roles `class_teacher` (word), child-scoped roles never granted | inconsistent / built-not-used |
| `timetable_run` 0 rows, `materials_line` 0, `expense` 0, `stock_move` 0 | built-not-used |
| `staff_note` name | inconsistent |
| `child_state` name | inconsistent |
| rung/skill_set leftover names | inconsistent |

## 9. What I could not verify

- Whether `access_table`, `access_reach`, `data_register` and `pii.child/pii.staff` are read by database functions or policies (only application code was scanned).
- Whether `db/schema.sql` matches the live database column for column.
- `approval.by`, `access_log.actor`, `change_log.reason/after` and `staff_note.reporter`: I did not read their values beyond shape; `change_log` may also hold names.
- Why the 266 G2 children exist (no ADR or migration read). Whether they are applicants, an old roll, or test data is a question for Nimish.
- Table-budget 87 vs 88 live: which one is wrong.
- Row-level security policy correctness (only that RLS is on and policies exist).
- Engine "touches" is a regex match on SQL text; an ORM-style or dynamic table name would be missed.
