# Handoff: plan/nightly-green-1211 (11 Dec 2026, thread "Make the platform production grade")

Test-side fixes for the red nightly, pushed on a plan/ branch with Nimish's OK (11 Dec 03:26 UTC, decision card).
- u185, u200: `test.skip(!link)` became an assertion. test_gates forbids a browser test skipping itself; a link left behind by another test is a fault to see.
- test_curriculum_goal d5: deletes an Advance question nobody answered. The CI shard's earlier tests leave answers, and deleting an answered question was refused by the item_result FK.
- Code-side fixes: PR 1546 (claude/project-thread-sheuuw).
