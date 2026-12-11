# Handoff: plan/nightly-green-1211 (11 Dec 2026, thread "Make the platform production grade")

Test-side fixes for the red nightly, pushed on a plan/ branch with Nimish's OK (11 Dec 03:26 UTC, decision card).
- u185, u200: `test.skip(!link)` became an assertion. test_gates forbids a browser test skipping itself; a link left behind by another test is a fault to see.
- test_curriculum_goal d5: deletes an Advance question nobody answered. The CI shard's earlier tests leave answers, and deleting an answered question was refused by the item_result FK.
- Code-side fixes: PR 1546 (claude/project-thread-sheuuw).

## Second push (11 Dec): engine tests the seed outgrew
- test_studio_prompt_routes/_guards: `_school` drops the later seeded NUM skill.lesson v2 draft (#1477) inside the test's
  transaction, so the version numbers the tests read start from the live v1 again.
- test_people: the role list includes `curriculum_lead` (ADR 0199).
- test_studio_step_runs: an unscored lesson prompt writes `draft`, not `checked` (ADR 0202).
Local: 77 passed across the four files.
