# Gap register: what the system is today

**Read on 4 Dec 2026** from the live database and the code, in five lanes. Full evidence is in the five files beside this one. "Checked" means the coordinator re-ran the count or read the line; "reported" means one lane found it and it was not re-checked.

Kinds of gap: **missing** · **half-built** · **built, not used** · **duplicated** · **unlinked** · **inconsistent**.

## A. The learning chain, link by link

**Corrected 4 Dec, after Nimish challenged the first version.** The first version said three links were cut that are not. It had checked that one column was empty, not where the link is actually kept, and it ignored what the Grades 1–4 brief already records. Every row below was re-run on live.

The chain: grade → subject → topic → learning outcome → how of teaching → rubric → educator's marks and notes → assessments → the child's picture → the parent.

| # | Link | State on live | Evidence |
|---|---|---|---|
| A1 | Grade, subject, topic | In place | 14 topics (6 maths, 8 English); all 155 question skills carry one |
| A2 | Outcome's topic | Agreed, not loaded | Model agreed (ADR 0126), sheet built, 9 Grade 1 add/sub outcomes approved 30 Nov. In the live table 0 of 3,427 outcomes carry a topic; the 9 sit in the sheet and a result file. Maths has no topic yet for money, shape, time, measure. Already listed in the brief as H1 |
| A3 | Outcome to skill | Tied | 4,114 links; in Grades 1–4, 2,007 of 2,037 outcomes have at least one. They point at the 244 list (see A9) |
| A4 | Outcome to activity | Tied for Grades 1–4 and K2 | Grades 1–4: 1,248 of 1,312 activities; K2: 976 of 977. K1, Nursery, Playgroup: 0 |
| A5 | Rubric on an activity | In place, as four level descriptions on each activity | Grades 1–4: 1,245 of 1,312; K2: 872 of 977; Nursery: 686 of 738. K1: 53 of 640; Playgroup: 0 of 254 |
| A6 | How of teaching (activity, project and so on) | Not found | An activity has steps (all of Grades 1–4) but no field for its kind. Not settled whether "capability = how" in ADR 0126 is meant to cover it; no live column holds a capability |
| A7 | Activity to skill | Tied below Grade 1 only | K1, K2, Nursery, Playgroup: all tied. Grades 1–4: 0 of 1,312 (already in the brief) |
| A8 | Educator's marks to the picture | Built, not yet used | 22 marks from one moment, 0 notes, 0 of 2,218 evidence rows from a mark. The K1 pilot (M6) is the first real use |
| A9 | Two skill lists | The real break | Questions and papers use one list (155). Outcomes, activities and evidence use another (244). 46 are joined, to only 13 on the other side |
| A10 | Picture to parent | Drafted, nothing sent | 42 report drafts, 0 sent; "send" only sets a flag; 0 consent rows |

What feeds the child's picture today: written maths answers only. 2,218 pieces of evidence give a picture for 28 of the 72 children on 12 skills. 109 skills have no questions, and 87% of marks are not yet confirmed by a person (reported, not re-run).

## B. People

| # | Gap | Evidence | Kind |
|---|---|---|---|
| B1 | No parent or guardian anywhere | No table, no column (reported; no guardian table in the live list, checked) | missing |
| B2 | The real roll is 72 | 338 child rows; 266 are inactive Grade 2 records nothing points to (72 enrolled, checked) | inconsistent |
| B3 | Roles are not enforced on the site | The permission check answers yes to all but two actions (checked, `apps/web/lib/access.ts`); the database has 15 roles | half-built |
| B4 | Staff emails and names outside the private area | 531 approvals hold an email (checked); 1,562 mark confirmations (reported) | inconsistent |
| B5 | "Who did it" is typed text | About 25 columns; decisions are logged in about 12 places (reported) | inconsistent |
| B6 | Campus is half-modelled | Classes carry a campus; child, period and attendance do not (reported) | half-built |

## C. Blocks and workflows

| # | Gap | Evidence | Kind |
|---|---|---|---|
| C1 | The site goes around the engine | 107 site files use the database helper, 63 use the engine (checked) | inconsistent |
| C2 | The n8n flows do not run | No run on live was started by n8n (checked); production has no n8n (reported). The nightly picture rebuild last ran 18 Sep; old voice recordings are never deleted automatically | built, not used |
| C3 | Workflows are not declared as blocks | `workflows.json` has no start, owner or approver per workflow (reported) | missing |
| C4 | Money, stock, attendance and staff sit undeclared | About 3,000 lines in the shared `core` folder (reported) | inconsistent |
| C5 | One step is not a block | Timetable, materials and fortnight are one step of 62 files, 9,946 lines (reported) | inconsistent |
| C6 | Workflows lean on each other | 23 imports across workflows, including a loop between bank and print (reported) | inconsistent |
| C7 | Two word-lists for subjects | 583 of 1,148 sessions match no subject (checked) | inconsistent |
| C8 | Outside calls and prompts off the rails | Three outside calls outside the adapters folder; six prompt purposes with no scored eval (reported) | inconsistent |

## D. Built and not used

- Money and stock: 0 rows; nobody on live holds the role to approve or pay (reported).
- 26 of the 56 approved wireframes are placeholders (reported).
- Two child pages and two question libraries do the same job (reported).
- 15 hand-made tables beside the shared one; 79 one-off forms (reported).

## E. Safety and running

| # | Gap | Evidence |
|---|---|---|
| E1 | The repository is public | `gh repo view` (reported; also in HANDOFF) |
| E2 | Backups unconfirmed, restore never tested | `docs/backup.md` (reported) |
| E3 | Children's data law (DPDP) | No delete or expiry routine, breach plan, grievance contact or processor list (reported) |
| E4 | No practice environment; one server | (reported) |
| E5 | Nightly checks failing since 26 Nov; 82 of about 3,400 tests run per change | (reported) |
| E6 | Change files dated into the future | Up to 20 Feb 2027 (checked) |
| E7 | PyMuPDF is AGPL and the engine imports it | (reported) |

## What is sound

One approvals table, one change log, one record of every engine run, append-only evidence, names in their own area, access rules on all 88 tables, clean style checks, a deliberate release order with rollback.

## Correction to the blueprint page

`school-os-blueprint.md` read as if `workflows.json` already declared each workflow's start, owner and approver. It does not (C3). The blueprint's structure is on hold until the slices below are agreed.

## Proposed slices, repair before extend

| Slice | What it settles | Gaps it closes |
|---|---|---|
| 0. Safe ground | Private repository, tested restore, practice environment, checks green, voice deletion | E1–E6, C2 |
| 1. People | One record per child, guardian and staff member; roles enforced; names out of public tables | B1–B6 |
| 2. One curriculum chain | Finish the Grades 1–4 consolidation already agreed (ADR 0126, 0128), do not redesign it: load topics, one skill list, one subject list, settle how of teaching | A2, A4, A6, A7, A9, C7 |
| 3. One evidence door | Rubric marks, educator notes and assessments all feed the picture, for every child | A8 |
| 4. Parent desk | Consent, WhatsApp out (report, notice) and in (leave, complaint, RSVP) | A10, B1 |
| 5. The day | Timetable, attendance, cover, gate and bus | C4, C5 |
| 6. Staff | Leave, staff attendance, the month's pay inputs | new |
| 7. Money and stock | Taken live | D |
| 8. Lab door | How an experiment adds evidence without touching the core | new |

Running through every slice: the engine becomes the only writer (C1), and each workflow is declared as a block (C3, C6).
