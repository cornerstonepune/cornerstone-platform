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

## Third push (11 Dec, after 1545/1547/1546)
Browser tests brought up to the pages the UX batches shipped, and the real page bugs they found fixed:
- Page fixes: BrandMark clear space (the idle top progress bar is now `invisible`); check-paper table fits a 1280 laptop (narrower Question/Result/Action); sign-off bar fixed above the phone tab bar; Make's "How many" field fits its placeholder (8.5rem column); rail fold button's name starts with its visible word (axe 2.5.3); phone ticks keep their 44 px label; phone eyebrow hidden under section tabs (heading in first quarter); How it works gets workflow tags + an action; taxonomy gets an action and next step; bank grid counts link to their questions again; fees names link (EntityLink); Setup's title is School setup in screens.json/help.json.
- Test updates (pages changed by B1–B6, ADR 0213): u51 drops the retired ten-row rule (ADR 0213 rule 12) and accepts a page lit by the menu/tabs as having its next step; u77/u94 read role tags; u104/u11/u16/u45/s4 child-page tabs; u17/u46/e2e/u84/u134/u71 updated to the new layouts.
- Local proof: fresh DB (bin/testdb fresh), 42 files then the follow-ups, all passing.
- Added: bin/prod-bar (+ sanctity SQL), bin/audit, bin/audit-process, docs/audit, .github/workflows/prod-bar.yml (nightly live bar, counts only).

## Fourth push (11 Dec, after the dispatched full run on d4e038b)
Full run 48720594195, shards 2 and 3 (shard 1 still running then). Fixed:
- Child map: the "Every one of <name>'s answers…" line names the child through EntityLink (u187-names-link).
- Child page: the first-check button's text is one flex item, so no gap opens between the name and "’s" (it read "Chetan ’s").
- Assessments: the four "Make an assessment" ways wrap inside a card no wider than the screen, right-aligned on a phone (u43 off-screen).
- Phone: the eyebrow also hides when the section tabs sit just before the header (/make pages; u43 heading under 240 px).
- Assessments table: the Next step carries its state words as a title ("2 answers to judge").
- Tests re-pointed to pages the UX batches moved: u36 (colour key on ?tab=checks; Grade and class is a tab; the trail's Back/Forward are not the child's actions), u68 (waits for the notes stat; reads "to judge" from the Next title), u76 (approve on ?tab=home).
Passed locally on a fresh bin/testdb: u175, u78, u187, u36, u43, u68, u76 (u175 and u78 failed on CI only; watch them on the next full run).
- u175 on CI: u110 left its year 2039-40 holding today (starts yesterday), so family-rows' "this year" became 2039-40 and its next year 2028-29: the fee children had no 2027-28 grade. u110's afterAll now moves that year off today. Reproduced and fixed locally (u110 then u175).
- u156 on CI: /fees without a year opens the plan holding today; u168/u170 leave a 2026-27 plan that holds today, so the 2027-28 family was not listed. u156 now names year=2027-28 (as u175 does). s40 failed once on CI (MD.WORD Hard stories), passes locally: watch.
