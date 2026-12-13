# ADR 0223: the maths web is a table of objective links

Date: 2026-12-13 · Status: accepted (Nimish chose "Yes, plan branch + ADR" on "Can I store the maths web in the database as
its own table?", 13 Dec 06:33 UTC; he asked for the graph, "mastery is not linear", 04:22 UTC)

Goal: none — stage 1 of the maths engine plan (artifact FE7sMsVnGiJPVVkmNpEXwc); proved by `packages/engine/tests/test_objective_web.py` and, on live, by `web_check` reporting 0 loops and 0 needs in a later grade.

## Context
A child reaches an objective through the objectives it needs, and an idea returns in later grades with bigger numbers. The
database held no link between objectives: `skill_prerequisite` links skills, was seeded all-to-all (282 rows, every skill
"needing" REASON.FIND_MISTAKE) and was never checked. The drawn maths web (85 objectives of place value and add/subtract,
G1-G4) lived only in a page.

## Decision
- New table `objective_link` (from_code, to_code, kind `needs` / `helps` / `same_idea`, rule, status `proposed` / `checked`
  / `sent_back` / `retired`, made_by, checked_by, run_id).
- Every link traces to its run: `run_id` is a not-null key to `flow_run`.
- A checked link has a checker who is not its maker (CHECK).
- Standing `needs` links never form a loop (constraint trigger).
- Refused links are kept as history, never deleted, so the system can learn from them.
- `engine curriculum web --strand <S> [--apply|--check]` proposes links by code from config `curriculum.web`: idea lanes by
  words, the nearest earlier objective in a lane, the lanes a lane builds on, and "same idea with no bigger numbers". It
  never marks a link checked. Runs `web_dry`, `web_apply`, `web_check` (no spend).
- A checker (a model with a rubric and gold, or a person) moves links to `checked` later. That is its own step and eval.

## Consequences
- Proposed links are visible and countable, but nothing reads them for a child's level until checked links exist and the
  prediction test (hidden answers predicted from neighbours vs today's levels) is scored.
- `skill_prerequisite` is left as it is; it is not the web.
