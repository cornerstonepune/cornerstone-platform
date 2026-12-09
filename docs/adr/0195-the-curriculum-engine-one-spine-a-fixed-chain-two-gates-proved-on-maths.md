# 0195 — The curriculum engine: one spine, a fixed chain with two gates, every lesson Engage → Understand → Connect, proved on maths by 21 goalposts

Date: 2026-12-09
Goal: none — proved by the 21 sentences of slice `curriculum-maths` in `scoreboard.json` (`engine curriculum goal <id> --live`). Done for maths =
A1–A7, D1, D2, D5 PASS on live; B1–B4 and D4 passed once; C1–C5 seen in the maths classes. Then a second subject with no code
change, only seeded rows.
Status: ACCEPTED (Nimish, 9 Dec 2026, project thread "Design the curriculum engine spine": "broadly aligned"; "the process is
sacrosanct, but the nuances of the process, the prompts, etc., can also be developed and changed"; on the goalposts, "very
specific, well quantified goalpost against which we can measure this particular part of the engine"; on the 21 lines, "rest
everything is fine"; on the testing ground, "math has questions also, assessments also, topics and everything. Teachers are
using the tool. No other subject has come on this. So let's make sure that that's our testing ground").
Builds on ADRs 0119 (draft → checked → signed → live → retired; one named signer a subject), 0124 (stations learn from worked
examples; every loop has a stop), 0126 (competency = the skill, imported), 0128 (one chain; marks reach an objective through
their question; no hand sorting), 0129 (sources as framework rows; the subject sheet). Replaces the goal list of
`docs/loop/notes/curriculum-workflow-spec.md` (G1–G8) with the 21 lines below; its bars B1 and B3 are carried over.

## Context
Baseline on main, 9 Dec (fresh local copy, `/mnt/project-files/curriculum-engine/baseline-2026-12-09.md`): 0 of the 8 goals of
30 Nov pass. One of 11 skill stations has a passing score; `engine curriculum build` was ticketed and never built; none of the
28,700 active questions leads to an objective (a question carries engine skill codes only); 73 of 410 Grade 1–4 maths
objectives sit under two or more skills; nothing in the database refuses a row nobody checked or signed. Earlier rounds stalled
for three reasons named in ADRs 0119 and 0124: nobody signed (1,848 rows made, 0 signed), a bar a loop could chase (0.90), and
no check that read the live system.

## Decision
1. **Seven nouns, nothing else.** Source (framework statement, book page) → Competency (NCF, imported, never written by us) →
   Objective (`learning_objective`: "the child can", one topic, levels Easy / Medium / Hard / Advance) → **Unit** (new: ordered
   objectives, big idea, end task; a project lives here) → **Lesson** (new) → Question (`item`: one primary objective, a level,
   an answer worked out by code) → Evidence (`evidence_event`, append-only). No milestone layer.
2. **An objective has one home**: one skill (`learning_objective_skill`, one row an objective) and one unit
   (`learning_objective.unit_code`). `learning_objective.unit` stays the source's own heading, as printed.
3. **A question reaches its objective through its kind.** Questions of one skill set and one template are made by one rule, so
   the link is one row per (skill set, template), `question_objective`, not 28,700 rows. A question is shown under an objective
   only through a live link. Marks are never rewritten (ADR 0128).
4. **The chain is fixed**: 1 read the book (code + vision; every page read or flagged) · 2 pick topics (a person) · 3 find what a
   child should do · 4 match to the map and NCF (code dedupes by code) · 5 order into units (code refuses cycles) · **G1 the
   subject's signer approves the unit map** · 6 write each lesson (core prompt + subject sheet) · 7 known mistakes and fixes
   (code confirms in maths) · 8 questions at the four levels · 9 a separate checker, which never sees the maker's reasoning
   (ADR 0129), plus code rules · **G2 an educator signs, then the subject's signer countersigns; their edits become worked
   examples** · 10 publish (code). Steps, order and gates are code; each model step's words are a versioned `prompt` row per
   subject, live only with a recorded passing score.
5. **The database refuses a live row with no maker, checker and signer** (A5). `curriculum_unit`, `lesson` and
   `question_objective` carry `made_by`, `checked_by` (never the maker) and `signed_by` (a member of staff); a lesson also
   `countersigned_by`. A CHECK refuses status `live` without them; a hidden test tries.
6. **Every lesson is Engage → Understand → Connect, in that order, held by the database** (A2). Three parts, each with at least
   one step; Engage names its kind (game, activity, story, real task), lasts 3–5 minutes and may not cite a book page; only
   Connect may. "It never starts with the textbook."
7. **The signer is named per subject**, a `config` row `curriculum.signer.<SUBJECT>` holding a member of staff. With no signer
   the gates are built and nothing publishes (C1 then reads "no signer"). **Maths: Nimish** (9 Dec 2026, 09:29 IST: "i will
   sign up on math"). So his time is the cost: G1 is one page per grade (the unit map, approved unit by unit or all at once
   after reading the rows the checker doubted); G2 he countersigns a list of educator-signed lessons, each readable in under
   10 minutes, with the oldest wait shown first and its days against C1's 7.
8. **Stops (ADR 0124)**: 3 versions a step, 1 retry a row, a rupee ceiling a run, priced before it runs (`--estimate`). A
   sampled bar (B) is passed once per topic; a fail stops the run and reports; nothing loops on it.
9. **The first run is our own maths, Grades 1–4, with no textbook**: existing objectives and questions through steps 4, 5 and
   9, then G1, then the child and class pages read the result (D1–D3). A textbook chapter is the second run. K1/K2 maths is out
   until Nimish says otherwise.
10. **Goalposts are scoreboard lines with a command that reads live**; no session ticks one. Test books are pages we write
   ourselves; real textbook pages and scans never enter git.

## The 21 goalposts (slice `curriculum-maths`)
A — exact, nightly on live, 100%: A1 every live question leads to one objective, its competency (or "none" with a reason) and
a source · A2 every live lesson Engage → Understand → Connect, none opens with the book · A3 every page of an uploaded book read
or flagged, every printed exercise number found · A4 every maths answer worked out by code · A5 the database refuses a row with
no maker, checker and signer · A6 no prompt version live without a recorded passing score · A7 no objective with two homes, no
duplicates, every confirmed answer still counts.
B — judgement, sampled once per topic, a fail stops: B1 30 live rows read blind by the signer: 27+ pass, 24 or fewer fail,
25–26 read 30 more and need 54 of 60 · B2 the checker catches 36+ of 40 planted bad rows and wrongly rejects at most 4 of 40
good ones · B3 the same input run twice gives the same objectives for 9 rows in 10 · B4 at G2, 7 lessons in 10 signed with
under a fifth of the words changed; a step past its edit limit switches itself off.
C — use: C1 nothing waits at a gate more than 7 days · C2 upload to G1 in 30 minutes, a lesson signed in 10 (median) · C3 8 in
10 published maths lessons marked taught or not taught within their week · C4 among objectives with 20+ answers, Easy right
more often than Medium, Medium than Hard, for 8 in 10 · C5 cost per chapter under a ceiling set after the first run.
D — understanding (maths): D1 every confirmed maths answer shows on the child's page under its objective and level · D2 every
state says how many answers it rests on; nothing secure on fewer than `state.secure_min_answers` over `state.min_days`; under 3
says "not enough yet" · D3 every maths class with a marked paper has one page: per objective, secure / getting there / not yet
/ not seen, and who to regroup · D4 the class educator writes her own view of 10 children first, then agrees with 8 states in
10 · D5 every Grade 1–4 maths objective has 5+ questions at each level or is on a named gap list.

**Goal 22, A8 (9 Dec, #1320):** every Grade 1–4 maths objective holds a Cambridge Primary Mathematics 0096 statement of its own
stage (G2 → Stage 2) as meets, partly_meets or extends, or has a reason; every such statement is held, or sits on the gap
list. This is the Source step of the G2 slice (Nimish, 9 Dec: one vertical slice, goals in maths terms; no Cambridge login,
so the public framework is the source). It reuses `engine curriculum stmt-match`, with no second linker. Its v1 failed in
November because a word shortlist of 8 lost the right objective (recall 0.35, DECISIONS-LOG.md:92). With one grade's
objectives (109 for G2), the model sees them all (`--band`), and Nimish's signed G2 page becomes its gold.

## Amended 2026-12-09: a grade is held against two stages (#1341, goal 22 `a8-source-linked`)
The first live G2 statement match (run 4a06878e, 9 Dec) asked only Stage 2 and capped a statement at 3 objectives: 10 of 48
codes found nothing and 59 of 66 links were partly_meets. The school's grades straddle the framework's stages (its G2 counts to
1000 and covers the tables to 10x10, Stage 3 work; Stage 2 basics sit in its G1). So `stmt.band_level` holds a list per grade, its
age's stage and the next (G1: Stage 1-2, G2: 2-3, G3: 3-4, G4: 4-5); band mode names up to `stmt.band_max_matches` (8) objectives
per statement; a statement held by another grade's objective is still asked for this grade. a8 passes when every in-scope
objective holds a statement of one of its grade's levels and every statement of any in-scope grade's levels is held, on the gap
list, or reasoned. The redo is one fixed run, `stmt_match_g2_redo`: revert run 4a06878e, then the band run (ceiling INR 200).

## Amended 2026-12-09: which statements must be held, and gaps (#1346)
- Statements counted by a8 = a framework's `stmt.scope` levels and kinds that some `curriculum.scope` grade's `stmt.band_level` list holds. Stage 5 only widens what G4's objectives may link to; the school has no G5, so Stage 5 is never a gap.
- `engine curriculum stmt-gaps` drafts one machine objective (home band from `stmt.gap_home`) for each statement a8 counts as held by nobody; a8 and stmt-gaps read one helper (`engine/core/stmt_scope.py`). Drafts only; the educator sign-off pass per grade decides. Nimish 9 Dec 10:50 UTC: "whatever gaps are there in the mapping … fill in those gaps … set up math for grade 1-4".

## The 30 Nov goals, retired into these lines (one scoreboard)
G1 → A6 · G2 → A1 and D5 (a gap is named, never silent) · G3 → B3 · G4 → B1 and B2 · G4a (under 1 in 10 held) → dropped: a
held row is a gap-list or sent-back row that A1, D5 and C1 already count · G4b → B4 · G5 → A7 and A1 · G6 → A5 · G7 → A7 ·
G8 → the definition of done (a second subject with no code change). `curriculum-workflow-spec.md`'s goal list is history.

## Consequences
- Three new tables (`curriculum_unit`, `lesson`, `question_objective`; table budget +3) and one column pair on
  `learning_objective` (`unit_code`, `unit_ord`). Migration `20270316090000_curriculum_spine.sql`, additive.
- Screens (need Nimish's `loop approve`): `CE-unit-map` (G1), `CE-lesson-sign` (G2), `CE-class-maths` (D3); then the studio.
- The B and D4 lines need a person: the subject's signer (B1, B4) and a class educator (D4). Until named they read FAIL with
  the reason, never PASS.

## Rejected
- A milestone layer between objective and unit: a word no curriculum framework uses; one more join to check.
- A link row per question: 28,700 rows a person could never sign; a template is one rule.
- Nimish marking answer keys: he ended his marking sheet on 30 Nov; gold comes from published sources, the school's own rows
  and educators' edits.
