# Gap register: what the system is today

**Second check finished 4 Dec 2026.** Every row below was either re-run on the live database or the code by the coordinator, or tested by a second reader whose job was to disprove it (`6-second-check-code.md`). Rows still open say so.

The first version of this page was wrong in nine places, listed at the end. They shared one fault: an empty column or one file was read as "missing", without finding where the thing is really kept or what the project's own notes already say.

**States:** in place · built or agreed, not live · not designed · needs a decision.

## A. The learning chain

Grade → subject → topic → learning outcome → how of teaching → rubric → educator's marks and notes → assessments → the child's picture → the parent.

| # | Link | State | Evidence |
|---|---|---|---|
| A1 | Grade, subject, topic | In place | 14 topics (6 maths, 8 English); all 155 question skills carry one |
| A2 | Outcome's topic | Agreed, not live | ADR 0126; sheet built; 9 Grade 1 add/sub outcomes approved 30 Nov. On live 0 of 3,427 outcomes carry a topic. Maths has no topic for money, shape, time, measure. Brief: item H1 |
| A3 | Outcome to skill | In place | 4,114 links; Grades 1–4: 2,007 of 2,037 outcomes have one. They use the 244 list (A9) |
| A4 | Outcome to activity | In place for Grades 1–4 and K2 | Grades 1–4: 1,248 of 1,312 activities; K2: 976 of 977. K1, Nursery, Playgroup: 0 |
| A5 | Rubric on an activity | In place | Four level descriptions on each activity. Grades 1–4: 1,245 of 1,312; K2: 872 of 977; Nursery: 686 of 738; K1: 53 of 640; Playgroup: 0 of 254 |
| A6 | How of teaching (activity, project…) | Not designed | Steps exist on every Grades 1–4 activity; no field for the kind of class. Open: does "capability = how" (ADR 0126) cover it? |
| A7 | Activity to skill | In place below Grade 1; not for Grades 1–4 | K1, K2, Nursery, Playgroup: all tied. Grades 1–4: 0 of 1,312 (in the brief) |
| A8 | Educator's marks to the picture | Built, not live | 22 marks from one moment, 0 notes, no evidence from a mark. First real use is the K1 pilot (M6) |
| A9 | Two skill lists | Needs a decision | Questions and papers: 155. Outcomes, activities, evidence: 244. 46 joined, to 13 on the other side |
| A10 | Picture to parent | Built, not live | A September trial: 42 notes, 9 approved, 0 sent, none since 2 Oct. "Send" sets a flag only. 0 consent rows |

**What feeds the picture today:** written maths. 2,230 pieces of evidence, every one from a mark a person confirmed (1,799 confirmed marks). The picture updates when a mark is confirmed; last update 4 Dec. It covers 28 of 72 children on 12 skills.

**Still open:** 11,684 machine-read marks sit as candidates (4,103 read as correct, 2,971 unreadable, 2,227 wrong, 1,253 need a person, 1,130 blank). Backlog or old trial scans: not settled. Questions exist for every Grade 1 and 2 skill; 52 of 65 Grade 3 skills and 57 of 66 Grade 4 skills have none.

## B. People

| # | Item | State | Evidence |
|---|---|---|---|
| B1 | Parent or guardian | Not designed | No table or column in any schema. PROJECT.md §1 ruled parents out of v1 |
| B2 | The roll | In place | 72 enrolled (K1 21, K2 22, G1 13, G2 11, G3 4, G4 1). 266 inactive Grade 2 rows with nothing attached: leftover to clear |
| B3 | Who sees what | In place, by decision | Row rules in the database and the engine (ADR 0101). The site shows every feature to all staff on Nimish's instruction of 22 Oct 2026 (`apps/web/lib/access.ts`). 15 roles defined, 6 in use. One hole: moving a child is checked on the site only |
| B4 | Staff emails in public tables | Needs a decision | 531 approvals and 1,574 mark confirmations hold an email |
| B5 | "Who did it" as typed text | Needs a decision | About 28 table columns |
| B6 | Campus | In place for one campus | A child's campus comes through their class. Periods and attendance carry none, so a second campus with other timings needs a change |
| B7 | Money roles | Built, not live | Nobody on live holds the operations or founder role, so no claim can be approved or paid (M4 not started) |

## C. Blocks and workflows

| # | Item | State | Evidence |
|---|---|---|---|
| C1 | Site reads the database directly | In place, by design | Its own database role and row rules (ADR 0046, 0101). 107 files read; 11 also write with their own SQL: is that allowed? Needs a decision |
| C2 | n8n | Built, not live | Six flows designed; production runs only the engine and the web server; hosting is an open question in PROJECT.md §6. Effect today is small: the picture updates on confirm, voice recording is off and no voice notes exist. It matters before voice notes, WhatsApp or anything on a clock |
| C3 | Workflows declared as blocks | Mostly in place | `workflows.json`: every step says who does it, what it takes, what it gives, its files, screens and whether it is live. Not declared: what starts a step |
| C4 | Hand-overs between workflows | In place | 23, each written down with its reason and held by a test. One pair runs both ways: bank and print |
| C5 | Money, stock, staff, attendance code | Needs a decision | About 2,700 lines in the shared folder, not named as workflows in the map |
| C6 | Steps too big to be blocks | Needs a decision | N4: 62 files, 9,946 lines. N1: 54 files, 9,582. N9: 33 files, 6,026 |
| C7 | Timetable and curriculum use different words | Not designed | Sessions exist for 2 classes. 565 fixed blocks carry no subject, by design. 583 use 22 day-block words (math, reading, me time, clean-up) that match none of the 13 subjects. No map between them; 0 of 1,148 sessions name an outcome |
| C8 | Attendance | Built, not live | 1,809 rows for 19 children, June to 6 Nov; nothing since |
| C9 | Outside calls and prompts | Mostly in place | Four outside calls sit outside the adapters folder. Three unused prompts are switched off. One prompt scored 63% against a 97% bar (ADR 0019) |

## D. Built, waiting, or doubled

- Money and stock: built, 0 rows (M4, M5 not started).
- 26 of 56 approved wireframes say "Built. Placeholder."
- Two older pages (the first child page and the first library) are marked frozen in PROJECT.md; no date to retire them.
- 15 hand-made tables beside the shared one; 79 one-off forms beside a shared form used twice.

## E. Safety and running

| # | Item | State | Evidence |
|---|---|---|---|
| E1 | Repository is public | Needs a decision | `gh repo view`: PUBLIC |
| E2 | Backups | Partly confirmed | Log archiving confirmed. Daily backups and point-in-time recovery "not confirmed" (`docs/backup.md`). A restore drill ran 9 Nov on a test database, not from Supabase |
| E3 | Children's data law (DPDP) | Partly in place | Consent table (0 rows), a data register of 9 rows (what, why, how long, who sees), 48-hour voice deletion rule. Not designed: deleting a child's data, a breach plan, a grievance contact |
| E4 | Environments | Not designed | No practice site. The "standby" is a swap during release (ADR 0089), not a spare |
| E5 | Checks | Failing | The nightly full suite (3,436 tests) has failed 14 nights running, 20 Nov to 3 Dec. Each change runs a list of 72 |
| E6 | Change files dated ahead | Needs a decision | Up to 20 Feb 2027 |
| E7 | PyMuPDF licence (AGPL) | Needs a decision | Imported in 12 engine files; no decision recorded. FET, also AGPL, has one |

## What is sound

Evidence only from marks a person confirmed. The picture updates itself. Row rules on every table, applied by one function. Hand-overs written down and tested. One approvals table, one change log, one record of every engine run. Names in their own area. A data register. Clean style checks. A release order with rollback.

## What the first version got wrong

1. "No outcome has a topic": agreed and trialled, not loaded.
2. "No skill is tied to an outcome": 4,114 links exist.
3. "No rubric for activities": it is the four levels on each activity.
4. "87% of marks unconfirmed" as a fault: evidence uses only confirmed marks.
5. "Roles are barely enforced": the rules are in the database; the site's openness is Nimish's decision.
6. "The site goes around the engine": direct reading is the design.
7. "The picture is never rebuilt": it updates on confirm.
8. "Voice recordings are never deleted": none exist; recording is off.
9. "Workflows are not declared": they are, step by step, with hand-overs.

## Proposed slices

| Slice | What it settles | Rows |
|---|---|---|
| 0. Safe ground | Private repository, backups confirmed, nightly green, licence, dated files | E1–E7 |
| 1. One curriculum chain | Finish the agreed Grades 1–4 work: load topics, one skill list, tie activities to skills, settle how of teaching | A2, A6, A7, A9 |
| 2. Educator's marks | The K1 pilot, then every grade: marks and notes feed the picture | A8 |
| 3. Parent | Guardian record, consent, WhatsApp out and in | A10, B1 |
| 4. The day | Day blocks mapped to subjects, attendance, cover, gate and bus | C7, C8 |
| 5. Staff | Leave, staff attendance, the month's pay inputs | new |
| 6. Money and stock | Roles granted, taken live | B7, D |
| 7. Tidy | Who-did-it columns, emails, big steps, n8n hosting, site writes | B4, B5, C1, C2, C5, C6 |
| 8. Lab door | How an experiment adds evidence without touching the core | new |
