# Audit lane 4: the learning chain, end to end

Date: 2026-12-04. Read-only. Live database (Supabase `ruznbyngtfjsaymuylhm`, SELECT only, `count(*)`, no `pii` values; only `count` on `pii.educator_note`). Code read: `packages/engine/engine`, `apps/web`, `supabase/migrations`. Words: educator, Easy / Medium / Hard / Advance.
Gap classes: missing / half-built / built-not-used / duplicated / unlinked / inconsistent.

## Bottom line (bad news first)

The chain exists as tables for every link. As a working chain it holds for one thing only: **a written answer on a maths question set, G1 to G4 (28 children), reaching `evidence_event` and `child_skill_state`.** All 2,218 evidence rows and all 301 skill-state rows are that one kind (`channel=item, kind=written`). Rubric marks, educator notes and the roll-up to learning outcomes feed nothing live. The parent report reads written answers only, and nothing is delivered.

## 1. One row per link

| # | Link | Tables | Live count | Code that writes it | Screen | Verdict |
|---|---|---|---|---|---|---|
| 1 | Grade | `grade` | 14 (PG, N, K1, K2, G1 to G10) | seed | everywhere | holds. Children sit only in K1 21, K2 22, G1 13, G2 11 active (277 inactive rows, band G2), G3 4, G4 1. G5 to G10: no children |
| 2 | Subject | `subject` | 13 | seed | setup | holds |
| 3 | Topic | `topic` | 14 rows: NUM 6, ENG 8 only. `learning_objective.topic_code` is NULL on **2,593 of 2,593** active outcomes | seed | skill-sets | **half-built.** Topic hangs on `skill.topic_code` (155 skills), not on outcomes. 12 of 13 subjects have no topics. ADR 0126 (topic is where) not applied to outcomes |
| 4 | Learning outcome (`learning_objective`) | `learning_objective` | 3,427 rows, 834 retired, **2,593 active.** Active by band: G1 467, G2 ~440, G3 ~277, G4 ~237, K2 ~920 (some counts per subject below). Active with `subject_code` NULL: 514 (97 in G1 to G4, 417 in K2) | loader, curriculum proposals (`curriculum_proposal` 11,725) | curriculum screens | holds, with a hole: 514 outcomes have no subject |
| 5 | Outcome to activity | `activity_objective` | 2,669 rows (machine 1,923, school 746). **1,703 of 2,593 active outcomes have at least one activity (66%). 890 have none** | `w1_bank/link_approve.py` | lesson page | holds for G1 to G4 and K2. **Missing for K1, N, PG:** 0 of their 1,628 activities link to an outcome (they link to skills only) |
| 6 | Activity ("how of teaching") | `activity` | 3,921: G1 432, G2 424, G3 254, G4 202, K1 640, K2 977, N 738, PG 254 | loader | `period/[id]` tab "Activity" | exists. **No field says the method** (activity-based, project-based, etc.). Columns are band, strand, steps, thinking, materials, levels. `grep` finds "project-based" only in `docs/notes/standing-orders.md` and `docs/sources/register.json`. **Missing** as data |
| 7 | Rubric for each activity | `activity.level_0..level_3` (four level sentences) | 2,137 of 3,921 have all four, 2,869 have at least one level. The 7 `rubric` table rows are **a different thing**: English written-answer marking rubrics (R_ENG_*), tied to question types, not activities | `fn10-rubric` migrations (F.N 10, 15 rows signed off) | `period/[id]` tab "Rubric" (`RubricRows`) | **half-built.** 55% complete; G3 has 40 "-subject" activities with only 9 having levels; PG has 0 of 254. Two things called rubric: **duplicated name, unlinked** (`rubric` has no activity link) |
| 8 | Educator marks the rubric | `activity_observation` | **22 rows. All written in one second: 2026-11-16 08:27:42, route `form`, outcome `as_expected`, 22 children, 1 activity (K2 ENG), reached level 0 or 2.** Looks like a test | `w3_read/lesson_level.py:_write_one` (form), `voice_confirm.py:104,246` (voice) | `period/[id]` child grid | **built-not-used.** `voice.screens_enabled=true`, `recording_enabled=true`, yet 0 educator notes (`pii.educator_note` has no rows) and 22 form rows on one day. 1,148 sessions, all `planned`, 21 with an activity |
| 9 | Educator's qualitative notes | `pii.educator_note`, `pii.note_claim`, `activity_observation.note_id`, `staff_note` | `educator_note` 0 rows; `note_id` set on 0 observations; `staff_note` 0 (and that table is feedback about the system, not about children) | `voice_confirm.py` | `notes/note-panel.tsx`, `/voice` | **exists but empty.** Also `voice.sarvam_no_retention_confirmed=false` |
| 10 | Question bank | `item` | 51,635 (active 43,513, retired 8,122). **Only 46 skill sets of 155 have any item** | `w1_bank/generate.py` | setup/question-bank | holds for 46 skills, **missing for 109** (G3 52, G4 57 sets have none) |
| 11 | Papers, scans, marks | `sheet_instance` 530, `capture` 1,071 (processed 1,057, error 14), `item_result` 13,483 | **Only 1,787 item results are confirmed (13%).** 11,696 sit as `candidate` (needs_teacher 1,256, unreadable 2,981, correct 4,103, wrong 2,226, blank 1,130) | `w3_read`, confirm SQL fns | children/assessments | holds but a **marking backlog of 87%** |
| 12 | Written answer to evidence | `evidence_event` | 2,218 rows, all `kind=written`, 28 children, **12 skills** (NUM.OPS.01 900, OPS.02 424, OPS.03 359, PRB.02 270, OPS.05 124, PRB.03 68, MEAS.04 32, PV.01 18, PV.03 10, PV.02 10, FRAC.01 2, OPS.04 1). All confirmed. Range 2026-07-24 to 2026-12-03. Per child min 8, median 56, max 221 | `confirm_*` SQL functions (migrations 20260918130000, 20260924090000, 20260928100000, 20261015090000) | children, growth | holds, narrow |
| 13 | Evidence to child's skill picture | `child_skill_state` | 301 rows, 28 children, 12 skills, `kind=written` 301, `kind=observed` **0**. States: practising 132, not_enough_yet 114, secure_to_recheck 25, emerging 17, patterned_error 8, secure 5. `n_events`: 10 rows have 0 events, 69 have 1 | `assess/graph.py:rebuild` -> `rebuild_child_skill_state` + `rebuild_child_observed_state` | growth/[id], children | holds for written only. `grade_code` NULL on all 301, `adults` NULL on all 301 (the grade rule columns are never filled) |
| 14 | Picture reaches the parent | `parent_note` | 42 notes, 16 children, one week (2026-09-28), created 29 Sep to 2 Oct. **Approved 9, sent 0.** `consent` has **0 rows**. Latest note `lines=[]` | `w4_close/parent_report.py`, `report_lines.py` | `growth/[id]/parent` | **half-built.** See section 4 |

Outcome counts by band and subject (active): G1 ART 34, COM 24, ENG 74, GP 24, HIN 78, HSC 24, NUM 124, PE 13, SCI 40, none 32. G2 ART 31, COM 22, ENG 81, GP 36, HIN 79, HSC 43, MAR 6, NUM 122, PE 6, SCI 38, none 19. G3 ART 26, COM 22, ENG 42, GP 23, HIN 46, HSC 26, NUM 81, SCI 35, none 21 (plus MAR 1, MUS 1, PE 1). G4 ART 31, COM 20, ENG 39, GP 27, HIN 75, HSC 24, MAR 36, NUM 75, SCI 36, none 25 (plus PE 4). K2: 417 with no subject, ENG 397, others small.

Skills with questions, by difficulty (active items, per skill set): Easy 46 sets, Medium 46, Hard 42, Advance 44. Per set: min 16, median 216. The 155 `skill_level` rows exist for all four levels (Easy 155, Medium 155, Hard 151, Advance 153), so **109 skills are defined at four levels with zero questions.** By grade: G1 4 of 4 skills have items, G2 20 of 20, G3 13 of 65, G4 9 of 66.

Activities with an outcome link: G1 428 of 432 area (all rows but 2 to 3 per subject have one), G2 all except the 8 unsubjected, G3 about 74% (14 of 40 unsubjected), G4 all but 1. Exact per band and subject in the SQL below.

## 2. The three inputs to the child's picture

| Input | Reaches `evidence_event`? | Reaches `child_skill_state`? | Code path | Weight | Rows proving it | Feeding live? |
|---|---|---|---|---|---|---|
| (a) Rubric marks from activities | Only by form `lesson_level.py:205` and note-confirm `voice_confirm.py:116,257`, and **only through `activity_skill` rows whose `source <> 'machine'`** (`CHOSEN_SKILLS`, `voice_confirm.py:30`) | Through `rebuild_child_observed_state`, kind `observed` | level mark config `voice.level_mark` (3 yes, 2 sometimes, 0 and 1 not yet); entry mode weight in config `observed.weights` per grade (individual names count, "group as expected" never opens secure) | 0 evidence rows with `observation_id`; 0 `observed` states. The 22 observations hit an activity whose only skill link is `machine` -> no evidence written | **No.** And no G1 to G4 activity has any `activity_skill` row (0 of 1,312), so the door is closed for all of G1 to G4 even if educators mark |
| (b) Educator's qualitative notes | Voice note -> confirm -> same door as (a). A note is stored as `pii.educator_note`; it never becomes evidence by itself | Same as (a) | `voice_confirm.py`; trigger `evidence_of_a_confirmed_note` | The note's outcome only moves a level; the words carry no weight | 0 notes, 0 evidence | **No.** The words of a note never score anything and are not shown to the parent |
| (c) Assessment results | Yes: `item_result` confirmed -> `evidence_event` (kind written) | Yes: `rebuild_child_skill_state` | confirm SQL functions; `next_difficulty()` | Right / wrong / blank, three signals; thresholds are rows (`grade.secure_level`, `secure_days`, `recheck_days`, `level_rule` 12) | 2,218 events, 301 states | **Yes, the only one.** Written, maths NUM.* only, 28 children |

Dead trap: the roll-up `w3_read/chain_picture.py` (evidence -> learning outcome -> step -> topic -> subject -> capability -> three words) is the code that would combine all inputs. Its written branch joins `item.skill_set_code -> skill.lo_code`, and **`skill.lo_code` is NULL on all 155 skills**, so no written answer reaches an outcome. Its seen branch uses `activity_observation -> activity_objective` and does work without skills. It is called only from `cli_nightly.py` (`--picture`), by no route and no screen. **built-not-used.** ADR 0128 says the same ("0 of 155 question sets has an objective").

## 3. The joints

| Joint | Table | Rows | Ties to | Result |
|---|---|---|---|---|
| Outcome to skill | `learning_objective_skill` | 4,114 (machine 1,703, person 399, school 2,012) | **registry** skill code (4,114 of 4,114 in `registry_skill`, 0 in `skill`) | 2,403 of 2,593 active outcomes have one |
| Skill (engine) to outcome | `skill.lo_code` | 0 of 155 | none | **unlinked** |
| Skill (engine) to registry | `skill.registry_codes` array, `skill_registry_link` | 46 of 155 skills have a registry code; 61 link rows, 13 registry skills | | 109 skills are not tied to the registry |
| Skill to question | `item.skill_set_code`, `item.skill_codes` | 51,635 items, all have both. 46 distinct skill sets. `skill_codes` are registry codes | | only 16 of 244 registry skills have any item |
| Activity to skill | `activity_skill` | 4,463 (machine 746, school 3,717). K1 918, K2 953 school + 746 machine, N 1,311, PG 535. **G1 to G4: 0** | registry code (4,463 of 4,463 in registry, 0 in `skill`) | 3,921 activities: 64 tied to neither an outcome nor a skill |
| Activity to outcome | `activity_objective` | 2,669 | outcome code | K1, N, PG 0 |
| Rubric line to skill | `rubric.skill_codes` (7 rows) | links to EN3.* and EN4.* codes | written-answer rubric only | **missing** for activity rubric levels (`activity.level_n` has no skill column) |
| Outcome to framework | `objective_statement` | 3,573: CS-PROGRESSION on_step 1,405, CS-PROFILE counts_toward 2,068, external (NCERT, NCF, Cambridge) 100. **All `source=machine`** | | no human has approved any |
| Skill to profile group | `skill_profile_group` | 244 | | per ADR 0115 |

Counts tied to nothing: **169 active outcomes** have neither an activity nor a skill. **890 active outcomes** have no activity. **64 activities** have neither outcome nor skill (G2 8, G3 26 plus others). **109 of 155 skills** have no question and 155 of 155 have no outcome.

Parallel ladders, not reconciled:
1. `registry_skill` (244, NUM.OPS.01 style, used by evidence, activities, outcomes) versus `skill` (155, ADD.3D1D style, used by questions, difficulty, items). Bridge: 61 rows `skill_registry_link` and an array column. Evidence lands on the registry code, never the engine code: `evidence_event.skill_code` matches `skill.code` in **0 of 2,218** rows and `registry_skill.code` in 2,218. **duplicated, unlinked.**
2. `framework_statement` (3,126 rows, 8 frameworks) versus `learning_objective` (3,427): joined by machine-written `objective_statement`; external frameworks reach only 100 links.
3. `skill.topic_code` versus `learning_objective.topic_code` (NULL) versus `learning_objective.unit` text: **inconsistent.**
4. Two "picture" stores: `child_skill_state` (kind written or observed) and the on-demand `chain_picture`. Different keys (registry skill versus outcome).

## 4. What a parent receives today

Tables: `parent_note` (body, `lines`, `approved_by`, `sent_at`), `approval` (kind `report_line`, `parent_note`), `consent`. Code: `w4_close/parent_report.py` (model writes, code checks, second model reviews), `parent_facts.py` (facts), `report_lines.py` (two approvals, `send`). Screen: `growth/[id]/parent`, `report`.
- Content: facts **from signed-off written answers only** (`parent_facts.py:20,67,79` read `kind='written'`). No rubric marks, no educator notes, no observed state.
- Approval: new rule is two approvals per line (educator of the class, then a coordinator) plus consent; the database refuses `sent_at` without both (`parent_note_sent_when_approved_twice`). Older rule: one `approved_by` (9 notes).
- Delivery: **none.** `report_lines.py:166-168`: "Nothing is delivered here: no message leaves the system." `send` only sets `sent_at`. `parent_note.channel` is NULL on all rows. Workflow doc says WhatsApp approval surface; no WhatsApp adapter exists in `engine/adapters` (cpsat, digits, fet, jev, llm, llm_budget, ocr, speech).
- Gone out: **0.** `consent` 0 rows, `sent_at` 0, 42 draft notes across 16 children, one week.
Verdict: half-built, and blocked at consent.

## 5. Coverage by grade

| Grade | Outcomes | Activities | Activity has rubric text | Activity to skill | Skills with questions | Children | Picture | Parent |
|---|---|---|---|---|---|---|---|---|
| PG | none active | 254 | 0 | 535 school | no | none | no | no |
| N | none active | 738 | 699 | 1,311 | no | none | no | no |
| K1 | none active | 640 | 53 | 918 | no | 21 | no | no |
| K2 | ~920 | 977 | ~855 | 953 + 746 machine | no (K2 uses voice flow) | 22 | no (0 observed states) | no |
| G1 | 467 | 432 | ~417 | **0** | 4 of 4 | 13 | written, 12 children | draft |
| G2 | ~440 | 424 | ~424 | **0** | 20 of 20 | 11 (277 more inactive) | written, 11 | draft |
| G3 | ~277 | 254 | ~210 | **0** | 13 of 65 | 4 | written, 4 | draft |
| G4 | ~237 | 202 | ~190 | **0** | 9 of 66 | 1 | written, 1 | draft |
| G5 to G10 | 0 | 0 | 0 | 0 | none | 0 | none | none |

Whole chain nowhere. Closest: G1 and G2 maths and English questions (written to picture to draft parent note). Subjects: only NUM is on the written path (all 12 evidence skills are NUM.*); ENG skills exist (`ENG.*` topics) and a rubric exists for English answers, but 0 evidence rows are ENG.

## 6. How a new way of learning adds evidence (tutor, project, science resource)

There is one table (`evidence_event`, the vocabulary in migration 20261205100000 names kinds written, observed, voice, project, performance) but **no single door**:
- written: SQL confirm functions after a person signs off an `item_result`;
- observed: `lesson_level._write_one` (form) and `voice_confirm` (voice, two functions);
- project, performance: the table allows them ("nothing writes one yet"), **no code writes them**;
- the rebuild (`assess/graph.py`) reads only `written` and `observed`;
- the parent facts read only `written`.
A tutor, project or science resource would need: a registry skill code (the evidence key), a human confirmation, a new insert path, a rebuild rule, and a parent-facts change. ADR 0131 says the tutor may read the platform but "never evidence", so by decision it adds none.
Rating: **missing** (no common door), and the observed door is **blocked by the `activity_skill source <> 'machine'` rule**.

## 7. Where code or data disagrees with the documents

1. GLOSSARY "skill = registry id as issued (NUM.OPS.01)" and "skill set = a skill at four levels". The live `skill` table is the skill set (155, codes like ADD.3D1D); evidence uses the registry code. Same word, two tables. inconsistent.
2. GLOSSARY lists states not_enough_yet, patterned, emerging, practising, secure, stretch_ready (six). Live `child_state` has seven (`patterned_error`, `secure_to_recheck` added); `stretch_ready` is on 0 live rows. The workflow doc says six states.
3. GLOSSARY "parent report: two approvals per line, needs consent". Live: consent 0 rows; 9 notes carry the old single approval. inconsistent.
4. Workflow doc: "Maths first", written weekly loop, "approval surface WhatsApp v1", parent output "Child A format" (misconception based). Code: parent facts are misconception-aware but delivery is not built; approval is on-screen.
5. Workflow doc has no rubric, observation or educator note step. The founder's chain (rubric, notes) lives only in ADR 0128 and the one-page note (still "proposed"), not in the agreed workflow. docs differ from the founder's description.
6. Workflow doc N10 says "evidence_events; child_skill_state"; code adds a second kind `observed` plus config weights, per ADR and the K2 picture migration. Fine, but not in the workflow doc.
7. CLAUDE.md: "Nothing structural in code". `voice.level_mark` and `observed.weights` are config rows: consistent. But `voice.outcome_moves_level` marked "unverified for every activity" in its own migration text.
8. `child_skill_state.grade_code` and `adults` NULL on all 301 rows although the migration (20261228090000, 20270120090000) designs them: half-built.
9. ADR 0128 says 1,862 marks; live now 2,218 (grew by 356). The "0 of 155 question sets has an objective" claim still holds.

## SQL run (all SELECT)
Table counts: `select table_name, count(*) ... query_to_xml` over all `public` base tables. Activity chain: `activity a left join activity_objective/activity_skill/activity_observation` grouped by `band, subject_code`. Outcomes: `learning_objective where not retired` with `exists` on `activity_objective`, `learning_objective_skill`, `objective_statement`. Evidence: `evidence_event` grouped by `channel, kind, source`, joined to `skill`, `registry_skill`. `child_skill_state` grouped by `state, kind, grade_code, n_events, adults`. Items: `item` grouped by `status, difficulty`, `skill_set_code`, `unnest(skill_codes)` against `registry_skill`. `item_result` grouped by `state, status`. `parent_note`, `consent`, `approval` counts. `config` rows `voice.%`, `observed.%`, `report.%`.

## Could not verify
- Which screen shows each link, beyond reading page files: no browser check.
- The exact per-band activity-with-levels and outcome band totals for G2 to G4 and K2 are approximate (marked ~) from the per-band-per-subject table.
- Whether the 22 observations are test data (all one timestamp, 22 children, one activity): inferred.
- `pii.educator_note` count read as empty from an aggregate that returned NULL.
- Whether the new two-approval report lines are in use on live: `lines` is `[]` on the newest note; I did not count `approval` rows of kind `report_line` (none appeared in the top kinds, so likely 0).
