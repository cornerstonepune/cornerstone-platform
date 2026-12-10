# Handoff: Curriculum Studio, ticket 05 (#1394), subject sheet prefactor

Branch `studio/t05` (worktree /home/claude/wt/t05), on a022624e3. Not pushed, no PR yet.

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
