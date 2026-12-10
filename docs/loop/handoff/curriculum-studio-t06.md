# Handoff: Curriculum Studio, ticket 06 (#1395), prompt page: edit, score, go live

Branch `studio/t06` (worktree /home/claude/wt/t06), on studio/t05 (9a825a883). Not pushed, no PR yet. No migration.

## What was built
- **Run time reads the subject's sheet** (closes t05's gap). `llm.generate(..., subject=, sheet=)` →
  `llm.active_prompt` → `prompt_sheet.for_run`: when the row found is the shared row of the version that is a core
  (`prompt_sheet.core_version`), its words become core + the subject's active sheet (or sheet version `sheet`, for a
  draft being tried or scored). Model, schema, effort, prompt id and version stay the shared row's; the flow_run
  request gains `sheet: {subject, version}`. Unchanged: no subject (every other caller), a subject-scoped prompt row,
  an older version than the core (evals by version), a subject with no sheet (shared words). A named sheet that is
  missing is refused, never guessed.
  - Callers that now pass the subject: Studio work (`studio_work`: steps 3, 4, 6, 8, the build's subject),
    `engine curriculum lessons` and `link-questions` (the scope's subject). `machines.model_ask` and
    `stmt_match.asker` take `subject`/`sheet`.
  - **Maths proof**: `tests/test_prompt_sheet_runtime.py` fakes the transport (`llm._dispatch`) and checks, for all 7
    purposes in scope, that a run for NUM sends exactly the bytes of t05's fixtures (`prompts_before_sheets/`, captured
    from a022624e3) and the same model list as the shared-row path. No prompt row, version, active flag or model moved.
- **Engine** (ADR 0211 split into three files under the 400-line ceiling):
  - `curriculum/studio_sheet.py`: the step and its sheet purpose (a checker step reads its writer's sheet), versions,
    latest runs, bars (`skill_bar.<skill>.*`), test cases, code prices of a try and a score.
  - `curriculum/studio_prompt.py`: `page`, `draft` (new version, `active = false`, `made_by`; logged in the same
    transaction as a `curriculum_fix` of kind `prompt`, target `prompt_sheet` `<purpose>/<subject>`, before/after
    version + words), `make_live`.
  - `curriculum/studio_prompt_runs.py`: `start_try`/`work_try` (3 of the build's placed objectives for lessons, 3
    waiting lines for objectives, 3 statements for link; keeps nothing but its run) and `start_score`/`work_score`
    (`evals.evaluate` on every case of the skill, split `all`, through `spend.capped` at the code-priced worst case).
    Both: flow_run `curriculum.studio.try|score`, one at a time per sheet (idempotency key), priced by code and refused
    402 via `studio_run.within_caps` before any call.
  - Routes: `GET /studio/builds/{id}/prompts/{step}`, `POST .../drafts|tries|scores|live`. `bin/engine contract` run.
- **Activation gate**: only `make_live`. It refuses (409) unless the version's latest score run finished and
  `bars.short(scores, current bars)` is empty, recomputed by code (a score row that claims `short: []` is not trusted).
  It flips `active` in one transaction and writes flow_run `curriculum.studio.live` (by, when = clock_timestamp,
  version, was, score_run, scores, bars).
- **Educator-edit share per version**: each version's live window (from the `.live` records; the seeded live version
  from the start), the writer step's machine rows of the build made in that window (`studio.made_rows`, `made_at` =
  `created_at`), the share of them with a fix (same rule as "AI kept as is").
- **Web**: `/setup/curriculum/studio/[id]/prompt/[step]` (drawing s4): core read-only, sheet editor ("Save as a new
  draft"), "Score draft vN · 58 test cases · ≈ ₹n", "Try on 3 objectives · ≈ ₹n", versions table (measures, edited by
  educators, state, "Make live" only when met), test cases, other steps; last try table. Run view's Prompt tab links
  to it ("Change the subject sheet"). Actions in `[id]/actions.ts`, each `mustHold("curriculum")` + `requireStaff()`.

## Tests
- Engine: `tests/test_prompt_sheet_runtime.py` (11), `tests/api/test_studio_prompt_routes.py` (9),
  `tests/holdout/test_studio_prompt_hidden.py` (3: access 403 on every route, money 402 before any call, engine refuses
  below bar even when the score row lies).
- Red first: the runtime tests failed before the code (`generate() got an unexpected keyword argument 'sheet'`); the bar
  tests were shown to bite by switching the bar check off (2 fail) and back on.
- Web: `tests/u1395-studio-prompt.spec.ts` (5). u1391-u1397 + u1395 + u160: 40 passed.
- Engine `-k "studio or prompt or sheet or skill or eval or llm or curriculum"`: 1043 passed; 2 failed, both the known
  flakies also failing on studio/t05 (`test_studio_step_runs` step_6, `test_spend_long_skill`).
- `bin/check` passes. `tests/test_web_gate.py` has one failure that is not this ticket's:
  `studio/start/actions.ts::priceStrands` (file unchanged here; fails on studio/t05 too).

## Gaps / for later
- **Step 4 (statement_match) and step 8 (questions)**: no Studio score for statement_match (its eval is
  `engine eval statement_match`, not a skill eval), so its sheet cannot go live from the page (the page says so). Step 8
  has no try (scored only).
- **The pin**: when a NUM sheet past v1 goes live, callers without a subject (lo-write CLI, skill evals, map agents)
  still use the shared row made from the pinned v1. Whoever wants those to follow must seed the new version as a file
  and move the pin (t05's one-source rule). Studio runs and the curriculum CLI follow the live sheet.
- "Add one from a signed lesson" / "See the 52" (drawing s4) not built (story 19/34, later ticket). No Discard: a draft
  is a kept row (the table never deletes); it just stays a draft.
- A score runs every case (`SPLIT = "all"`), not only `held`, to match the drawing's count.
- Unverified: a real model run of try/score (tests fake the adapter); the background tasks on a live server.
