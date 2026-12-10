# Handoff — Curriculum Studio ticket 08 (#1397): start a curriculum from the library

Branch `studio/t08` (worktree), not pushed. Spec #1389, drawing s2, ADR 0211.

## What was built
- **Engine, `engine/curriculum/studio_start.py`**: `begin` (one `curriculum_build` row; 409 when that subject + grade + source
  exists), `library` (subjects, grades, the subject's frameworks via `stmt.scope`, their statements, the levels
  `stmt.band_level` gives the grade, the framework's strands at those levels with codes, statements and "our objectives
  already", the subject and grade's own objectives and units), `start_estimate` (steps 3-5 priced by code before the build
  exists), `check_start` (400 for a bad source/subject/grade, 402 when any of steps 3-5's worst case passes its campaign
  cap: checked before anything is made), `link_only` (step 4 asks only about the chosen strands' statements).
- **Step 3, `engine/curriculum/studio_objectives.py`**: the build's statements no objective of the subject and grade holds
  become machine lines (`apply_seed.new_lo`, heading = strand's last part, `source_text` = "<fw> <code>"); then the
  learning-objective skill writes each line of the subject and grade not yet an objective (`lo_write.run/apply`), one line
  at a time with the pause check. Priced as writer + checker per line, one in five retried, worst twice.
- **Runs**: no second runner. `studio_run.start(..., then=[...])` keeps the steps to follow in the run's request;
  `studio_work.work` starts and works the next step as its own `flow_run` when a run ends ok and unpaused. Start runs
  `objectives` then `link`, `units`, and stops: gate 1 and later have no run. Step 4 is passed over with no framework
  (own objectives) or when none of the chosen strands waits.
- `units.plan(conn, t, grade, subject=None)`: a Studio build passes its own subject (no `curriculum.scope` needed); a subject
  other than the scope's gets unit codes `U-<subject>-<grade>-NN` so two subjects of one grade never clash.
- Routes: `GET /studio/library`, `GET /studio/start/estimate`, `POST /studio/builds` (202 {build, run}). `POST /studio/runs`
  still refuses step 3 on its own (400) — an existing test requires it; rerunning step 3 alone is a later ticket.
- **Web**: `/setup/curriculum/studio/start` (subject/grade FilterBar, source cards, strands DataTable with ticks, estimate +
  "Start · stops at gate 1"; an existing build shows "already being built" + Open it). Home gets a "Start a curriculum"
  action. Server action `start/actions.ts` → engine, then the run view.

## Seams and tests
- Seam 1 engine HTTP: `packages/engine/tests/api/test_studio_start.py` (8), rows in `tests/studio_start_rows.py`.
- Hidden: `tests/holdout/test_curriculum_studio_start_hidden.py` (money: step 4's cap refuses Start before anything is
  made; access: office/stranger refused on library, estimate, Start).
- Seam 2 screen: `apps/web/tests/u1397-studio-start.spec.ts` (4, run locally: pass).

## Left / unverified
- Pre-existing failure on main 917479412: `test_studio_step_runs.py::test_starting_step_6_writes_a_checked_lesson...`
  (lessons stay draft) — not touched.
- `lo_write.pool` compares a new objective with the whole grade's objectives, every subject (harmless, not narrowed).
- Not run against a real model; English G2 from 0058 not run end to end (the test proves a made-up subject with rows only).
- The wireframe s2 is not in design/approved.json (nor are s1/s3, already built). Upload-a-textbook is out of scope.

## Round 2 review fixes (10 Dec 2026, review `eval/reviews/round2-2026-12-10.md`)
- `POST /studio/builds` is atomic: the build row (`studio_start.begin(conn, ...)`) and its first run
  (`studio_run.start_in(conn, ...)`, the old `start` now wraps it) are written in one transaction; a refused run leaves no
  build.
- Cap: `studio_run.caps` adds up the worst case of every step that spends from one campaign (a step counted once per
  campaign) and `within_caps` checks each campaign once. `start_estimate` returns `caps` [{campaign, cap_inr, spent_inr,
  worst_inr}]; the page shows the expected price, the worst case and each campaign's spend and cap, the same numbers the
  refusal uses.
- Engine refuses (400) a framework that is not one of the subject's in the library (`stmt.scope` + `framework` row,
  `studio_start.frameworks_of`), and a subject with no framework starts only from its own objectives.
- Start page: one form. The ticked strands go with Start without pressing Price ("Price the ticked strands" is a
  `formAction` to `priceStrands`); all ticked = whole framework (`[]`). Every framework shown (no `slice(0, 2)`).
- `library()`: one query for the strands' holders (`studio_objectives.HOLDS`, shared with `_HELD`); no N+1, no copied SQL.
  `make_lines` lost its unused `by`.
- Tests (red first): `tests/api/test_studio_start_guard.py` (6), `apps/web/tests/u1397-studio-start-strands.spec.ts` (2).
- GLOSSARY: gate 1, pre-educator, version (of a lesson), countersign.

## Known gaps
- s2 "taught this year" column not built. The shown price is for the strands last priced; Start uses the ticked ones
  (the engine re-prices and re-checks caps).
