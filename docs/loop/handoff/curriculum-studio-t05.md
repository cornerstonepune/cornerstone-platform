# Handoff: Curriculum Studio, ticket 05 (#1394), subject sheet prefactor

Branch `studio/t05` (worktree /home/claude/wt/t05), on a022624e3. Not pushed, no PR yet.
Two commits: the split (f2333f59f) and the round-3 fixes (below, "Round 3").

## What was built
- A prompt in scope is now a locked core (git) plus a subject sheet (rows). `engine/core/prompt_sheet.py`:
  `compose(core, sheet)` fills the core's one `{{sheet}}` slot; `core(purpose)`; `sheet(conn, t, purpose, subject,
  version=None)`; `text(conn, t, purpose, subject, version=None)` is the prompt for a subject; `load` seeds the rows.
- Cores, with the maths wording moved out:
  - `skill.lesson` and `skill.lesson.validate`: `seed/skills/lesson/SKILL.md` keeps its title and opening paragraph; from
    "## The standard" to the end is the sheet. The front matter `sheet: {subject: NUM, version: 1}` names the sheet
    its shared rows are made from.
  - `skill.learning-objective` (+ `.validate`, lo-write's skill): the same split.
  - `statement_match` v2: `prompts/statement_match.v2.txt`. The sheet is the one sentence of examples
    ("Asking questions is not answering questions; ..."). The prompts.json entry v2 names it with `"sheet"`. v1 is unchanged.
  - A skill's checker reads its writer's sheet (`sheet_purpose`).
- Sheets are stored in seed files `supabase/seed/sheets/NUM/<purpose>.v1.txt` and loaded into rows of the new table
  `prompt_sheet` by `engine load --settings` (`settings.load_prompts`).
- `skill_spec.read()` still returns the same `standard` (core + pinned sheet), so spend estimates and every reader are
  unchanged.
- Migration `supabase/migrations/20270331090000_studio_subject_sheet.sql` (additive, runs twice). Table `prompt_sheet`:
  - one row per tenant, purpose, subject (FK to `subject`) and version; at most one active row per subject and purpose;
  - a version's words cannot be rewritten or deleted (trigger); only `active` can change;
  - RLS via `apply_conventions`; the engine can insert and update `active`; the website only reads.
  - Merging runs it on live: needs Nimish's OK.

## Proof of no behaviour change (no model called)
- `tests/fixtures/prompts_before_sheets/` holds each in-scope prompt as main composed it at a022624e3, captured before any
  change.
- `tests/test_prompt_sheet.py`:
  - core + maths sheet equals that text byte for byte for all 5 purposes;
  - after a load, the shared prompt row (subject null) has the same text and the same `active` as its seed, and
    `prompt_sheet.text(..., "NUM")` equals it;
  - a test subject that has only a `subject` row and a sheet row composes a different prompt from the same core;
  - a sheet's words cannot be updated or deleted, and only `active` moves;
  - a second load changes nothing.
  - Red first: ImportError (no `prompt_sheet`), then statement_match failed until its core existed.
- Prompt rows do not change, so evals score the same. No prompt's `active` flag changes. The maths sheet v1 rows are
  seeded `active = true` (that is the wording in use).

## For ticket 06
- Draft = insert a new `prompt_sheet` version with `active = false` and `made_by`. Score it by composing
  `text(conn, t, purpose, subject, version)`. Activate by moving `active`.
- Nothing calls a model with a subject's own sheet yet:
  - `machines.model_ask` and `stmt_match` call `llm.generate` without `subject`, so every subject reads the shared row.
  - Making a sheet live needs either a subject-scoped `prompt` row (the `prompt.subject` column exists, and
    `llm.active_prompt` prefers it), or `generate` composing from `prompt_sheet`. Ticket 06 decides which.
- The skills' `sources` (front matter) still name "Cambridge Primary Mathematics 0096" for the lesson skill. They sit
  outside the slot, so they are part of the core. A second subject's lesson will need them made general (ticket 09).

## Not changed
- `skills/lesson_maths.py` is arithmetic only (code computes numbers), with no prompt wording, so it stays code.
- No existing test was edited.
- `tests/core.txt` was not touched: the new test runs nightly until the orchestrator adds it.

## Round 3 (review 2026-12-10, round3-t05)
- The load never fails as a whole because of sheets. `prompt_sheet.load` moved out of `settings.load_prompts`; it now
  runs in `loaders.load_settings` and `load_all` right after `subject_map.load_subjects`. A sheet whose subject is not a
  row of the school, or whose file differs from the version stored, is skipped, logged as a warning and returned.
  Prompt rows are written before it and are unchanged.
  - **Order, still needed:** migration `20270331090000_studio_subject_sheet.sql` must run on live before the code that
    loads `prompt_sheet` is deployed (a missing table still stops the load). Merging runs it; needs Nimish's OK.
- Hidden test `tests/holdout/test_prompt_sheet_hidden.py`: text, version, purpose never updated; never deleted;
  truncate refused; one active per school, subject and purpose; only `active` moves, also as `app_engine`; app_web
  reads only. The engine's grant reaches update and delete: the trigger, not the grant, keeps the rows (comment fixed).
- GLOSSARY: "core (prompt)" and "subject sheet", told apart from "sheet template" and "sheet instance".
- Step 8: `skill.question-objective` (v2, active, live) is now core + `sheets/NUM/skill.question-objective.v1.txt`,
  byte-identical to a022624e3 (fixtures captured from that commit first).
- `statement_match` v1 is NOT split. It is loaded (inactive) and usable only by version (`engine eval statement_match`).
  It holds no subject wording to move (no examples sentence; its "school's words" line is in v2's core too). Splitting it
  needs a second NUM sheet version for the same purpose pinned by an older core: two pins for one subject and purpose,
  which the one-source rule below forbids. The core of a purpose is its newest seeded version's.
- Proof: `fixtures/prompt_rows_before_sheets.json` is every prompt row `settings.load_prompts` wrote at a022624e3
  (purpose, version, subject, model, active, effort, sha256 of json_schema and text; 101 rows), captured by running that
  commit's code. Tested with no database (a recording connection) and after a real load into a school with no subjects.
- One source of truth: the pinned sheet is made active only when no sheet is live for that subject and purpose
  (module docstring of `prompt_sheet.py`). Tests fail if the cores of one purpose pin two versions, if a pin is not seeded,
  or if after a load the active sheet is not the pinned version. Whoever moves `active` past a pin moves the pin with it.
- Small: migration header cites ADR 0195 and 0211; `sheet_text.Pin` is a frozen dataclass; `skill_spec.writer_purpose`
  is the one naming rule (`sheet_purpose` uses it); the shared bit (`compose`, `seeded`, `seeded_text`, `Pin`) moved to the
  leaf `engine/core/sheet_text.py`, so no import cycle; the sheets folder listing is cached (`functools.cache`).
- Red first: the new tests failed before the code (question-objective x4, pins x2, load skips x2, wording, second load);
  the row snapshot passed on both a022624e3's output and head, as it should (it guards the rows).

## Left for later (not built here)
- Ticket 06: a subject's own sheet used at run time. `llm.generate` / `machines.model_ask` / `stmt_match` still read the
  shared prompt row; maths runs are live and that path is unchanged in this ticket. Also 06: the activation-by-eval gate
  (nothing enforces it in the database yet).
- Ticket 09: maths wording still in cores: the lesson skill's `sources` (Cambridge Primary Mathematics 0096) and
  the maths word rule ("exchange" or "regroup") in the `_frame` files and statement_match's rules.
- The NUM `statement_match` sheet is general guidance (examples across subjects), kept byte for byte as maths' first
  sheet; a real per-subject version comes with ticket 06/09.
