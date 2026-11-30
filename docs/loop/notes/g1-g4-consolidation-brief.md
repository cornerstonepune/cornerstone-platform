# Grades 1–4 consolidation — the one brief

30 Nov 2026. Read this before any work on the Grades 1–4 map. It joins ADR 0119 (the map and the workflow, on
`plan/learning-map`), its spec (`docs/loop/notes/curriculum-workflow-spec.md`, same branch) and ADR 0122 (borrowed skills).
Numbers marked LIVE were counted on the live database on 30 Nov 2026; numbers marked AUDIT come from ADR 0119's AI-read audit.

## 1. The main goal
Every Grade 1–4 objective has been rebuilt through the one workflow, sits in one table with one home, and the checks find
nothing wrong. Nothing is made by hand; nothing is deleted (old rows retire with a pointer); every confirmed answer still counts.

## 2. The data we have (LIVE)
| What | Count |
|---|---|
| Objectives, Grades 1–4, in use | 1,667 (G1 467, G2 483, G3 325, G4 392); a further 370 already retired |
| Made by | all 2,037 by machine; 0 by the school, 0 by a person |
| Groups they sit in ("unit" text) | 843 grade-subject-unit groups; 543 different unit names |
| Topics | 14 rows exist (6 maths, 8 English); 0 objectives point to one |
| Skills (old list) | 244; 173 used by Grades 1–4. The new list is 72 (ADR 0119), not loaded |
| Activities, Grades 1–4 | 1,312 |
| Question sets (maths) | 155; questions in the bank: 43,841 active |
| Outside frameworks stored | NCF 818 statements, NCERT 739, Cambridge 1,264 (third-party copies) |
| Proposals in the queue | 11,725; 2,284 waiting for a person |

## 3. What is wrong with it
| Problem | Size | Source |
|---|---|---|
| No objective has a topic | 1,667 of 1,667 | LIVE |
| Units are fragments, about 2 objectives each | 843 units for 1,667 objectives | LIVE |
| Objective has more than one skill (two homes) | 332; a further 25 have none | LIVE |
| Objective has no subject | 97 | LIVE |
| Objective has no activity | 726 | LIVE |
| Activity has no objective | 64 | LIVE |
| Every activity→objective link is machine-made | 1,477 of 1,477 | LIVE |
| No question set points to an objective | 155 of 155 | LIVE |
| Almost no objective is aligned to NCF | 25 of 1,667 | LIVE |
| Objective→skill link unsound | about 3 in 10 | AUDIT |
| Objective repeats an earlier one in meaning | 410 (exact same words: 0 within a grade, 15 across grades) | AUDIT / LIVE |
| Activity is inferred, not an educator's plan | 925 of 1,312 | AUDIT |
| Skills: 116 stay, 72 merge or split, 50 are preschool, 6 drop | of 244 | AUDIT |

## 4. Database changes (each needs its own ADR and migration; none is made yet)
New tables, two:
1. `teaching_card`: one per objective: big idea, real-life hook, the six moves, words to teach. Nothing holds this today.
2. A mend link: known mistake → the activity that mends it. `skill_mistake` exists; the link to an activity does not.
New view, one: the "one table": one row per objective, reading each fact from the table that owns it.
New columns: a pointer from a retired objective or skill to its new home; the reason on an alignment (`objective_statement`
has the relation but no reason); station version, checker and "educator-seen" on each made row.
New guards: one skill per objective; topic and subject required; a row no maker-and-checker or person made is refused.
No change needed (already there, empty): `learning_objective.topic_code`, `skill.lo_code`, `objective_statement`.
Data, not structure: the 72 skills; topics for the nine subjects that have none.
Not found in any record: an earlier statement that "two tables" are needed. The two above are this brief's reading.

## 5. Why the output will be clean: six locks
Honest limit: nobody can promise 100% on machine-written wording. Structure can be made 100%; wording is measured.
1. **The database refuses** (100%): two homes, a missing topic or subject, a row with no maker and checker, a retirement
   with no pointer. The faults of section 3 that are structural cannot be written again.
2. **Code checks on every topic run**: no repeated step, every step different from the one below, nothing orphaned, the
   school's words ("exchange", "educator"), every confirmed answer still counts.
3. **A measured checker**: a second model that never sees the maker's reasoning. It must catch planted bad answers; a
   refused row is retried once, then held and never published.
4. **A person reads a blind sample** of 30 rows for a station's first two topics; 9 in 10 must be right.
5. **Nothing is destroyed**: old rows retire with pointers, so a bad topic run can be reversed.
6. **In use**: an educator's edit is counted; a station edited too often switches itself off.
Why earlier passes made garbage: the 16 Nov pass was code-checked with a 5% second look, and the 26 Nov mapping was made
by a session; neither was scored. Locks 1, 3 and 4 did not exist.
Weak point to decide: the checker's catch bar is 0.75, so one planted bad answer in four may pass lock 3. Proposal: 0.90
for any station whose rows publish without a person.

## 6. The stages (each must pass before the next starts)
| # | Stage | Passes when |
|---|---|---|
| 0 | Locks first: guards, the two tables, the view | a test tries each forbidden write and is refused |
| 1 | Recipes: tune stations with the borrowed skill files (ADR 0122) | `engine skill eval <station>` exits 0 |
| 2 | One topic, the spine: Grade 3 maths, addition and subtraction | spec G2, G5, G6, G7 |
| 3 | Same topic, the teaching chain | spec G3, G4, G4a |
| 4 | A second subject with no code change: Grade 2 Hindi | spec G8 |
| 5 | Every remaining topic, one at a time | the same checks per topic; done = all 1,667 objectives accounted for |

## 7. Loop parameters
Loop A (stage 1): station · up to 3 borrowed files · 3 tries · rupee ceiling · may edit only the station's instruction.
Loop B (stage 5): grade · subject · topic · rupee ceiling per topic · stops on the first failed check.
Never edited by a loop: answer keys, planted bad answers, bars.

## 8. Not known yet
- The topic list itself: it has to be made (station 2), because the 843 units are not topics.
- Today's score of any station (no scoring run yet; six can be scored, about ₹888 a pass; five have no held cases).
- Who marked each answer key; only `skill-group` carries Nimish's marks.
- The count of confirmed answers: the spec says 1,862; one simple count on 30 Nov gave 1,585. One definition must be agreed.
- The cost of one topic run.
