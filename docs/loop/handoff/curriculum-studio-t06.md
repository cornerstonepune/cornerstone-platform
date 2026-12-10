# Handoff: Curriculum Studio, ticket 06 (#1395), prompt page: edit, score, go live

Branch `studio/t06` (worktree /home/claude/wt/t06), on studio/t05 (9a825a883). Not pushed, no PR yet. No migration.
Two commits: the build (326360738) and the round-4 review fixes (below, "Round 4 fixes").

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
  - `curriculum/studio_prompt_runs.py`: `start_try`/`work_try` (`curriculum.studio.sheet_tries` of the build's placed
    objectives for lessons, waiting lines for objectives, statements for link; keeps nothing but its run) and
    `start_score`/`work_score` (a skill: `evals.evaluate` on the held cases through `spend.capped`; step 4:
    `stmt_match.reference_scores`, `engine eval statement_match`'s measure, through `_link_capped`), each at its
    code-priced worst case. Both: flow_run `curriculum.studio.try|score`, one at a time per sheet version (idempotency
    key `<purpose>:<subject>:<version>`), priced by code and refused 402 via `studio_run.within_caps` before any call.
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

## Round 4 fixes (review /mnt/project-files/curriculum-studio/eval/reviews/round4-t06-2026-12-10.md)
Red first: `tests/api/test_studio_prompt_guards.py` (16 tests) written before the code: 15 failed, 1 passed (a live
score already held its draft). All pass now.
1. **Two at once**: `draft` and `make_live` lock the sheet's rows (`studio_sheet.lock`, `select ... for update`) before
   they read the versions; a remaining unique clash is a 409 ("at the same moment"), never a 500. `make_live` takes
   `was` (the version the page showed live; the page sends it): another version live since → 409.
2. **Dead workers**: `studio_run.sweep` (the step runs' stale sweep, extracted, not copied) frees a try/score quiet past
   `curriculum.studio.stale_minutes`; the page shows it `stalled` and stops polling (only `running` polls). A live run
   beats its heartbeat on its own connection as it calls the model (at most twice within the threshold). Key per
   purpose:subject:version, so a run on one draft never blocks another.
3. **The score's core and split**: a score's request keeps `core` (`studio_sheet.core_mark`: core version and sha256 of
   the writer's and checker's cores); `make_live` refuses 409 when it differs from today's. A skill is scored on
   `split = "held"`, mirroring `engine skill eval`'s default `--split held` (checks/cli_skill.py `eval_`) and
   `skills/evals.cases` ("held (only these score it)"); smoke runs whole there too. The lesson skill: 6 + 21 + 6 = 33
   cases. The page shows the core mark (`data-core-mark`).
4. **Edit share per version**: a row is placed by the sheet version its maker (or its fix's `prompt_version`) names
   (`<purpose> <subject> sheet vN`); a row naming the core's prompt version, or nothing, is placed by when it was made
   and counted in `by_time` (the table says "n by when made"); a row made by an older prompt or by code is not counted;
   a row a person removed counts when its label names a version. Today's writers stamp the prompt version, not the sheet
   version, so in practice rows go by time until a writer stamps the sheet (later).
5. **Step 4**: scored by `engine eval statement_match`'s own measure (`stmt_match.reference_scores`, shared with the
   CLI's gold run) and bars (`eval.statement_match.*`), and can go live like a skill's sheet. Its try and score are held
   to a ceiling (`_link_capped`: a call that could pass it is never made). A call is priced by code from the core + the
   sheet's words, the longest statement and the longest objective list it could be given (`studio_sheet.link_call`),
   or what calls have cost so far when that is more; never 0 (refused 409 when it cannot be priced).
6. **Step 8 try**: not built. `link_questions.link` writes as it goes and its calls' cost rows are on the same
   connection, so a dry run by rollback would lose them; the page and the engine (400) say it is scored, not tried.
7. **Nothing structural**: `curriculum.studio.sheet_tries` (3) and `curriculum.studio.sheet_max_chars` (20000) are
   threshold rows (supabase/seed/thresholds.json); the try refusal names the steps from `curriculum_step`; the page gets
   `tries {count, of}` from the engine ("statements" for step 4), and the run view gets `sheet` per step (no SHEETS set).
8. `lessons._facts` is private again; `lessons.plan(..., made_too=True)` gives a dry run its objectives.
Also: `studio/start/actions.ts::priceStrands` now calls `requireStaff()` too (test_web_gate.py was red on t05 for it).

Round 4 test runs: engine `-k "studio or prompt or sheet or skill or eval or llm or stmt or lessons"`: 964 passed; the
known flakies only (`test_studio_step_runs` step 6, `test_spend_long_skill`, `test_english_foundation` network) and
`test_staff_load` (rows changed by another process mid-run; 10/10 alone). Web u1391-u1397 + u160: 40 passed.
`bin/check` and `tests/test_web_gate.py` pass.

## Gaps / for later
- Step 8 has no try (see 6). Rows do not yet name the sheet version they were made with (see 4).
- `within_caps` reserves nothing between the cap check and the run (same as every Studio run).
- **The pin**: when a NUM sheet past v1 goes live, callers without a subject (lo-write CLI, skill evals, map agents)
  still use the shared row made from the pinned v1. Whoever wants those to follow must seed the new version as a file
  and move the pin (t05's one-source rule). Studio runs and the curriculum CLI follow the live sheet.
- "Add one from a signed lesson" / "See the 52" (drawing s4) not built (story 19/34, later ticket). No Discard: a draft
  is a kept row (the table never deletes); it just stays a draft.
- The drawing's "58 test cases" now reads 33: a score runs the held cases, as `engine skill eval` does.
- Unverified: a real model run of try/score (tests fake the adapter); the background tasks on a live server.
