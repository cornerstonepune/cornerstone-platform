# Grades 1–4 map: the context document

## FINAL STRUCTURE (30 Nov 2026, end of day). Where anything below disagrees, this section wins.
**Model (ADR 0126, accepted):** objective → one topic (where, its only home) + one NCF competency or "none, with reason" (the skill) +
optionally one of 8 capabilities (how). Evidence stays on the codes it was recorded on. NCERT/NCF wording may be used (Nimish, 30 Nov).

**Goal:** every academic Grade 1–4 objective has one topic, one competency or a reason, and is kept, fixed, merged, moved to activities or
retired; made by a maker, passed by a different checker; scoreboard at target; no child's mark lost; no row made by hand.

**Order, each step a gate:** 0 guards (reworked to this model; every probe refused; K1/K2 unchanged) → 1 topic list → 2 maths grid, topics by
competencies, existing objectives dropped in, shown to Nimish → 3 placing exam on NCERT's own sorting → 4 pilot: addition and subtraction
G1–G4 → 5 the rest of maths → 6 other subjects, one at a time.

**Changed 30 Nov (ADR 0127):** steps 1 to 6 run as units, one grade and one subject, approved by Nimish one by one: Grade 1 maths, Grade 2 maths, Grades
3 and 4 maths together. Objectives are nodes of a graph between the Grade 2 and Grade 5 NCF outcomes, shared by grades, joined by before, side and cross edges.

**The loop (steps 4–6), one topic per turn.** Parameters: subject, topic, rupee ceiling. Turn: gather → sort each objective (keep, fix,
merge, activity, retire) → place (topic, competency) → code checks → checker → blind read of a sample → switch the topic's guards on.
A turn ends DONE (the topic's scoreboard rows at target) or STOPPED (a list for a person). It never retries until it passes: one retry a row,
three versions a station, the ceiling. Two STOPPED topics in a row end the loop. It may not edit answer keys, bars, guards or tests.

**Where the 1,569 came from (traced 30 Nov).** 1,297 were imported on 19 Sep 2026 as the school's short syllabus lines; 1,066 of them still carry that
line in `source_text` (1,055 different lines), and their wording was rewritten by Claude sessions on 16 Nov (DECISIONS-LOG 2026-11-16: "rule 7 bent",
code-checked, 5% second-reviewed); 231 have no old line stored. 272 (`-N` codes) were made on 16 Nov with no school line. Of 1,385 rewrites in the seed
(routines included) 8 cite a framework line. `docs/sources/register.json`: whether the September file was exported from the school's all-grade plan is unknown.
So the raw material is the school's line and NCF, never the 16 Nov wording. A `-N` objective stays only if the grid needs it.
**Where the lines are from (traced 30 Nov).** The school's own "Cornerstone School Syllabus - Grade N" tabs in the grade Planning Sheets (text
blocks, unit then bullets; sampled, not fully matched). `academic_LOs_raw.csv` and "Cornerstone_Skill_Map_v1" (README: "drafted by Claude for council
ratification", 14-15 Sep) are derived copies, not a source. The 231 rows with no old line came from 236 import rows with an empty line and a lesson
cell (Title / Focus / Key Concepts) in the unit column: that cell is their source (236 in the seed: Global perspectives 147, Home Science 73, Visual Arts 16).
**Grade 4 repeats Grade 3 in the import:** 301 of 400 G4 rows are G3 rows word for word (maths 88 of 89, the 89th is one typo; science 44 of 45;
Hindi 0 of 75). On live 68 of the 75 G4 maths objectives come from a line G3 also has, and the 16 Nov rewriting gave the two different sentences, so
the scoreboard's H10 (10) cannot see it. The school's OWN tabs are the same (read by eye, 30 Nov): the G4 Numeracy section has the G3 section's 63 bullets and 16 units; 55 match exactly and
the other 8 differ only by "art" replaced with "Visual arts" inside words ("PVisual artss of a whole"), so G4 was copied from G3 and find-and-replaced. Science
units are identical too; Home Science G4 reuses G3 and G1 units. The tabs hold 63 maths bullets, the import 89 rows: the extra rows are unexplained.
What is taught may be elsewhere: the "Parent planner" tabs differ from the syllabus (G3 Sep-Dec 2026 has angles, area and perimeter, nets; none in the
syllabus tab), and the G4 sheet's planner has months headed "GRADE 3". Term plans and fortnight plans unread. A question for the school, not a machine.
**Past scores exist** (DECISIONS-LOG 17 Nov, tune cases): `learning-objective` v4 gold 0.933, clean 1.000, catch 0.306; `skill-link` v2 gold 0.842,
clean 0.500. Section 10's "no score of any station" is wrong. Model calls run on the school's server: no key elsewhere.
**Nimish, 30 Nov:** budget yes (the ₹5,000 asked for, to the end of the maths pilot); go for the gate 0 database change, once its checks pass.

**Changed from below:** no 45/240 marks; no home among 72 "skills"; recipes are tuned after the grid, not before; placing needs a new station
(`skill-link` allows two homes, cannot say "none", and its key measures another task). Placing in a topic and in a competency are two questions.

**Amended 30 Nov, accepted by Nimish:** (1) examples: 45 maths rows marked once, 30 shown and 15 held, not 240; wherever this file says 80 or
240, read 45. (2) The pilot is addition and subtraction for **Grades 1–4** (about 39 objectives), not Grade 3 alone (about 6, too few for a 30-row
blind read). (3) Guards are switched on topic by topic by a seeded row, off at first, because today's rows break them.

30 Nov 2026. **Read this before any work on the Grades 1–4 map.** It joins ADR 0119 and its spec (both on `plan/learning-map`)
and ADR 0122 (borrowed skill files). LIVE = counted on the live database on 30 Nov 2026 with `g1-g4-scoreboard.sql` or
the same queries. AUDIT = ADR 0119's AI-read audit, no educator has checked it. PROPOSED = not decided by Nimish.

## 1. The goal
**Main goal: every Grade 1–4 objective has one home, was made by a scored maker and passed by a measured checker, and the
scoreboard (section 4) is at its target. No evidence mark is lost and no row is made by hand.**

One scoreboard, read from the database, says whether it is done. Nothing counts as done on anyone's word, the maker's or
the checker's. Three sub-goals, each a gate: **A. Clean structure** (sections 4 and 5, enforced by the database),
**B. Trusted recipes** (section 6), **C. Topic by topic** (section 7, one topic to the end before the next).

## 2. Words (three different things are called "skill")
| In the database | What it is | Size, LIVE |
|---|---|---|
| `registry_skill` | a skill: the old list. It becomes the 72 | 244 (173 used by Grades 1–4) |
| `skill` | a **question set** (glossary: "skill set"): questions at Easy / Medium / Hard / Advance | 155 |
| `skill_level` | one level of one question set | 614 |
Maths answers are recorded against `registry_skill`. Say "skill" for the first and "question set" for the second.

## 3. The data we have (LIVE)
- **1,667 objectives in use** (G1 467, G2 483, G3 325, G4 392): 1,569 academic, 97 routines, 1 character row. Every one has source `machine`.
- **Topics: none in use.** 14 topic rows exist (6 maths, 8 English); no Grade 1–4 objective points to one. `unit` is not a
  topic: 543 different texts, and many are whole lesson descriptors ("Title… Focus… Key Concepts…").
- 1,312 activities; 1,477 activity→objective links, all machine-made. 155 question sets; 43,841 active questions.
- 1,986 objective→skill links: 1,587 labelled `school`, 399 labelled `person`. The label does not say who checked them: #958's own
  note says the 399 were drafted by a model.
- Evidence: 1,862 marks from 1,585 confirmed answers (one answer can carry several marks; the two earlier figures were
  both right). All are maths, across 12 skill codes, and each of the 12 has exactly one new home in the 72 (private map
  file `~/cornerstone/learning-map-research/map/map.json`).
- Proposal queue: **499 still undecided**, not 2,284 (that count ignored the later decision rows).
- Outside frameworks: which wording may be kept is in the private notes (`~/cornerstone/learning-map-research`), not here: this repository is public.

## 4. The scoreboard: every problem, with its target (`g1-g4-scoreboard.sql`)
| # | Problem | Today | Target | How it is held |
|---|---|---|---|---|
| H1 | Academic objective with no topic | 1,569 | 0 | guard + station |
| H2 | Objective with two or more homes | 290 | 0 | guard |
| H3 | Objective with no home | 24 | 0 | guard |
| H4 | Academic objective with no subject | 0 | 0 | guard |
| H5 | Objective with no activity | 680 | 0, or a named gap | station; exceptions list |
| H6 | Activity with no objective | 64 | 0, or retired | station |
| H7 | Question set with no objective | 155 of 155 | 0 | guard + station |
| H8 | Objective with no NCF line | 1,544 | 0, where "none, with reason" counts | station; needs a wider relation list |
| H9 | Same words twice in one grade and subject | 0 | 0 | guard |
| H10 | Same words in two grades | 10 | 0, or a stated step up | code check |
| H11 | Banned word in the wording | 2 | 0 | code check |
| H12 | Wording not starting "The child" | 0 | 0 | code check |
| E1 / E2 | Evidence marks / skill codes behind them | 1,862 / 12 | never fewer; every code has one home | test before each retire |
| S1 | Objective→skill link unsound (about 3 in 10) | AUDIT | a person's blind sample at 9 in 10 | blind sample, section 6 |
| S2 | Objective repeats another in meaning (410) | AUDIT | 0 held, or merged with a pointer | checker + sample |
| S3 | Activity inferred, not an educator's plan (925 of 1,312) | AUDIT | shown as inferred until an educator edits it | provenance column |
| S4 | Subject text disagrees with the code on 126 rows | LIVE, seen in two pairs | nobody reads the text column | retire `subject` text |

S1–S3 cannot be computed by code: they need people's judgement on a sample. The scoreboard covers the rest.

## 5. The database
**Principle: the "one table" is a view (a contact card that gathers), not a new stored table.** The facts are shared with K1
and K2 (K2 alone has 1,390 objectives), and copying them into one sheet is how the duplicates began.
**There is no big saving in deleting tables.** Of the tables looked at, two are unread and can go; nearly all the rest are
used by kindergarten or live screens. The gain is one reading path and guards.

| Action | What | Why, with the evidence |
|---|---|---|
| **NEW (2)** | `teaching_card`, one row per objective | nothing holds it today. The page names it the first of two new tables |
| | `behaviour` (the 103 "chance to see" rows) | the page's second new table. Build it only when Nimish accepts the 103; first check whether `framework_statement` can hold them |
| **VIEW (1)** | `one_table`, one row per objective | reads each fact from the table that owns it |
| **COLUMNS** | `replaced_by` on `learning_objective` and `registry_skill` | no pointer exists on objectives today; without it nothing can retire safely |
| | `reason` on `objective_statement`, and relations `prepares` and `none` | the list today is meets, partly_meets, extends, on_step, counts_toward, evidence_for |
| | `mending_activity` on `misconception` | the "which activity mends this mistake" link is a column, not a table |
| | maker version, checker and educator-seen on made rows | `learning_objective` has no proposal link today; the link tables do |
| | `topic_code` filled, `lo_code` on `skill` filled | both columns exist, empty |
| **GUARDS** | one home, topic and subject present, retirement has a pointer, no row without a maker and checker | scoped to Grades 1–4, so K1 and K2 screens keep working |
| **RETIRE after the maths pilot** | view `objective_profile_group`, table `skill_profile_group` (244 rows) | no engine or web file reads the data (only a rules file, the schema dump and config name them); ADR 0119 supersedes them |
| | the default capability links: 1,569 G1–G4 `objective_statement` rows of `CS-PROFILE` | the page lists default capability links under "Remove the old layers" |
| **SIMPLIFY later** | four views over `skill_prerequisite` (audit and confirmed, twice) | 282 rows, all proposed, 0 confirmed; `skill_link_confirmed` is read by K2 screens, so it stays for now |
| | `registry_codes` / `difficulty` / `misconception_codes` (arrays on the question set) mirrored in `skill_registry_link` / `skill_level` / `skill_mistake` | checked: the mirrors agree today (0 differences on all three). Triggers keep them in step. Not part of this goal; 9 and 16 engine files read two of the arrays |
| **KEEP** | `learning_objective_skill`, `activity_objective`, `activity_material`, `activity_skill`, `topic`, `subject`, `grade`, `framework*`, `curriculum_proposal` | shared with K1/K2 or the queue. `activity_skill` has 0 Grade 1–4 rows, so it is not ours to change |
| **STOP READING** | `learning_objective.subject` (text) and `unit` | 126 wrong labels; `unit` becomes `topic_code`, the text stays as source history |

Net: +2 tables (one waits on Nimish), +1 view, then −1 table and −1 view after the pilot, plus simplifications later.
Each change is its own numbered migration with an ADR, additive first: add, fill, switch readers, then retire.

## 6. Trusted recipes: how the workflow knows what to build, without an endless loop
**Why it looped before (checked in the code):**
1. The maker is given rules but **no worked examples**. The `write` frame has six slots (standard, sources, inputs, school,
   failures, title) and none for examples; only the checker sees a reference piece of work.
2. The answer keys are small and their provenance mixed: 13–32 held test cases per station. Objective and activity keys
   came from machine review rounds; skill-link's came from the old registry's own links, so it cannot judge the 72; only
   `skill-group` carries Nimish's marks.
3. **0.90 was wrong of me to propose.** A bar set at the system's true quality passes only about half the time, whatever
   the work. On 30 cases: a station that is truly right 90% of the time passes a 0.90 bar 65% of the time; an 80% station, 12%.
   On 13 cases, one case moves the score 8 points. The loop was chasing luck. A bar does not make a station good; examples do.
4. The engine allows one retry per row (`RETRIES = 1`), so rows don't loop. The tuning loop has a money cap in the
   engine (`--max-inr`) but no cap on tries, so nothing stops a session rewriting an instruction over and over.

**So the design, in order:**
1. **Examples first.** Per station, a set of about 80 real rows, chosen by code to span every grade and subject, and marked
   right / wrong / fix by Nimish (first) and an educator (second, where the subject needs one). 50 go into the instruction
   as worked examples, each with its reason; 30 are held back and never shown. Code refuses a held case that appears in
   the prompt. Only the stations whose examples are marked can be tuned: start with `learning-objective`, the place
   station (re-keyed to the 72) and `topic`. 240 quick marks in all, once.
2. **The maker gets an examples slot** in the frame, and a checker is told what "wrong" looks like from the marked wrong ones.
3. **Three kinds of check, not one threshold:**
   - *Structure* (H-checks): decided by code and the database, exactly pass or fail. It cannot loop: the row is fixed once or refused.
   - *Judgement:* the existing bars (gold 0.70, clean 0.80, catch 0.75, smoke 0.80, not worse) stay as floors on the held cases.
     **Not raised.** A score is a floor plus a list of the failing cases, never a thing to be chased.
   - *Proof:* a person reads 30 rows blind. Be honest about what that proves: 27 of 30 right shows the true rate is above 0.76
     with 95% confidence; 30 of 30 shows 0.90. A bigger first sample (100 rows) is worth it for the first two topics: 90 of 100 shows 0.84.
4. **Stop rules, written in the goal file, checked by the loop itself:**
   - at most 3 versions per station; each new version must name the fault and the case it fixes, and a score change of one
     case is treated as luck, not progress;
   - a row gets one retry, then the exceptions list, and the topic carries on;
   - stop when: all floors met, or 3 versions used, or the rupee ceiling is reached. Then report the failing cases and ask. Never "keep going until".
5. **Nothing gates on a machine alone.** A row that passes is marked "machine-checked" until an educator has seen it, and
   educators' edits are counted; a station edited above its limit switches itself off.

Cost facts (LIVE estimate, no call made): one scoring pass of six stations ≈ ₹888; five stations cannot be scored yet (no
held cases: behaviour, materials, question, rubric, topic). The cost of a topic run is not known.

## 7. The order of work (a gate must pass before the next starts)
| # | Gate | Passes when |
|---|---|---|
| 0 | Structure: the new columns, the guards, the view, the pointer map of 244 → 72 | a test tries each forbidden write and the database refuses it; K1/K2 screens unchanged; E1, E2 hold |
| 1 | Examples: 240 marks (Nimish) | the examples slot and the held-case check exist; a station without marks refuses to run |
| 2 | Spine on one topic (Grade 3 maths, addition and subtraction) | scoreboard rows for that topic at target, twice (same structure on a re-run); E1/E2 hold |
| 3 | Same topic, teaching chain (alignment, card, activities, questions) | 27 of 30 blind sample right; exceptions under 1 in 10 |
| 4 | Second subject (Grade 2 Hindi), no code change | gate 2's checks, on seeded rows only |
| 5 | All other topics | scoreboard at target for every topic. Topic count comes from gate 2's `gather` |

Each gate is its own PR with its own checks. Loop A (stations) and Loop B (topics) are the only loops; both have the stop
rules of section 6. Parameters: A = station, max 3 versions, ₹ ceiling; B = grade, subject, topic, ₹ ceiling per topic.

## 8. What Nimish decides (nothing starts without it)
1. This main goal and the gates, yes or no.
2. The 240 marks: yes; and which educator marks the subject-specific ones.
3. The two new tables (the second waits for the 103 behaviours).
4. The outside-framework wording question on the learning-map page (private notes; not written here).
5. Open only because it is his to set: the ₹ ceiling for the first station run.
6. #956 is still open: the learning-map handoff says close it; left for Nimish.
7. May this document be pushed? This repository is public.

## 9. What I got wrong today, corrected here
- "Topics unknown": they were one query away; there are none in use. "2,284 proposals waiting": 499.
- "97 objectives have no subject" as a fault: they are routines and one character row, left out on purpose.
- "No record of the two tables": the learning-map page records them (teaching card, behaviour). My own "mend link" table was
  wrong: it is a column. "1,862 vs 1,585 disagree": they count different things.
- The 0.90 catch bar: withdrawn (section 6).
- "Should reports use the 26 Nov skill groups?" was never open: ADR 0119 says no screen should read that mapping.

## 10. Not known
Today's score of any station; the cost of one topic run; which rows of the 1,569 will be kept, merged or rewritten (the
audit's verdicts are AI-read); whether the 72 skills need moving after an educator reads them.
