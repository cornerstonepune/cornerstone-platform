# Spec: the curriculum engine, proved on maths (M11, ADR 0195)

## Problem Statement
The school's maths has objectives, a skill map, 28,700 questions, marked papers and educators using the tool, but the pieces do
not meet. No question leads to an objective, so a child's answers cannot be read as "what this child can do"; 73 of 410
Grade 1–4 maths objectives sit under two skills; nothing groups objectives into units or lessons; nothing refuses a row that no
one checked or signed. Three earlier rounds made rows that nobody signed, chased bars in loops, and were never checked on live.

## Solution
One spine and one fixed chain (ADR 0195). The first run takes our own Grades 1–4 maths through steps 4 (match to the map), 5
(order into units) and 9 (a separate checker), stops at gate G1 for the subject's signer, and publishes. The child and class
pages then read answers under objectives and levels. Every promise is a scoreboard line whose check reads live.

## User Stories
1. As Nimish, I want one command per goalpost that reads live and prints PASS or FAIL with counts, so that no session can tell me something is done that is not.
2. As the maths signer, I want to see each grade's unit map (units in order, their objectives in order, how many questions lead to each) on one page, so that I approve the structure once instead of row by row.
3. As the maths signer, I want to approve a unit, edit a row in place, or send it back with a note, so that the cheap fix happens before lessons are written.
4. As the maths signer, I want the page to say what the checker refused and why, so that I read only the doubtful rows.
5. As a coordinator, I want every question to lead to exactly one objective, so that a child's answer counts towards one thing.
6. As a coordinator, I want questions no objective fits listed on a gap list with the reason, so that nothing is forced or hidden.
7. As a coordinator, I want every Grade 1–4 maths objective to have 5 questions at each level or be on a named gap list, so that I know where questions are missing.
8. As an educator, I want each child's page to show every confirmed maths answer under its objective and level, so that I see what the child can do, not a list of marks.
9. As an educator, I want each state to say how many answers it rests on, and "not enough yet" under 3, so that I do not act on a guess.
10. As an educator, I want one page per maths class with, per objective, how many children are secure, getting there, not yet and not seen, and who to regroup, so that I plan the next lesson from it.
11. As an educator, I want to write my own view of 10 children before reading their pages, so that the school learns whether the pages agree with me.
12. As the maths signer, I want lessons that always open with a game, activity, story or real task, then build the idea, then connect to the book, so that no lesson starts with the textbook.
13. As an educator, I want to sign a lesson in under 10 minutes and have my edits kept as worked examples, so that the next lessons need fewer edits.
14. As a curriculum lead, I want each AI step's prompt editable per subject and live only after it scores, so that the process stays fixed while its wording improves.
15. As Nimish, I want every run priced before it runs and stopped at a ceiling, so that no step spends without limit.
16. As Nimish, I want a step whose edits pass their limit to switch itself off, so that a bad prompt cannot keep producing work people must fix.
17. As Nimish, I want every confirmed answer children gave to still count after the curriculum is rebuilt, so that no evidence is lost.
18. As a coordinator, I want to upload a book (PDF or photos), see every page read or flagged and every printed exercise number found, so that nothing in the book is skipped.
19. As a coordinator, I want to pick the whole book or some chapters, so that a run costs only what I need.
20. As Nimish, I want a second subject to run with only new seeded rows and no code change, so that the engine is proved general.

## Implementation Decisions
- Schema (migration `curriculum_spine`): `curriculum_unit`; `learning_objective.unit_code`, `unit_ord`; `lesson` (three parts as
  JSON with steps, `engage_kind`, `as_made`); `question_objective` keyed by (skill set, template); view `item_objective`. Status
  ladder draft → checked → signed → live (or sent_back, retired). CHECK constraints refuse signed/live without checker and signer,
  a checker equal to the maker, a lesson live without a countersignature, an Engage or Understand citing a book page, Engage
  outside 3–5 minutes.
- Goalpost module: `engine curriculum goal <name> [--live | --db URL]`, one function a goalpost, PASS/FAIL line with counts,
  exit 1 on FAIL; `--live` refuses a local address (as `engine family check`). Lines that need a person print FAIL with what is
  missing ("no signer named", "not sampled yet"), never PASS.
- Step 4 for questions: code shortlists objectives for each kind of question through the engine skill's registry links and the
  objectives under those registry skills, same grade. One candidate: code makes the link. Several: a CHOOSE step picks one; a
  separate checker (other model, never sees the maker's reasons) passes or refuses; one retry; refused twice goes to the gap
  list. None: the gap list. Planted bad links (B2) are made by code from code-certain links (a sibling objective, another grade).
- Step 4 for objectives (one home): an objective under two or more skills keeps one; code decides when one skill's questions
  already lead to it, a CHOOSE step otherwise; the others are retired with a pointer, nothing deleted.
- Step 5: a WRITE step groups a grade's objectives into ordered units with a big idea and an end task; code refuses an objective
  in two units, an empty unit, a cycle against `skill_prerequisite`.
- G1: screen `CE-unit-map` and an engine door; the signer is `config` `curriculum.signer.NUM`. Approving a unit signs its
  objectives' places and its kinds of question; publish (step 10) is code.
- Reads: the child page (`/growth/[id]`) and the class page read answers through `evidence_event → item_result → item →
  item_objective`; states by the seeded rule (`supabase/seed/thresholds.json` `state.*`).
- Every model step: a `prompt` row per subject, its machine WRITE or CHOOSE, priced by `--estimate`, capped per run, 3 versions a
  step, 1 retry a row (ADR 0124).

## Testing Decisions
- Test behaviour at the highest seam: the goal command's PASS/FAIL on a database, the CLI step's rows on a database, the page's
  words and numbers. Never layout.
- Database rules (A5, A2, one home) get hidden tests in `packages/engine/tests/holdout/` that try to break them.
- Model steps are tested with the machines' fake replies (prior art: `test_skill_machines.py`, `test_lo_write.py`); real scores
  come from `engine skill eval` on the server.
- Prior art: `engine family check` (`test_family_check.py`) for goal commands; `apply_seed` for code-checked writes.

## Out of Scope
K1/K2 maths. Subjects other than maths until maths is done. Character (ADR 0119). Copying any textbook text into git.
Parent-facing pages (the parent reads the existing reports).

## Further Notes
Order of slices: 1 goal checks → 2 questions to objectives + one home → 3 units + G1 → 4 publish + child and class pages (D1–D3)
→ 5 lessons (steps 6–8, G2) → 6 book upload + topic pick → 7 prompt setup screen → 8 results back onto lessons and prompts.
Live migrations need Nimish's go, asked once per batch. Open with Nimish: the maths signer, the pilot textbook.
