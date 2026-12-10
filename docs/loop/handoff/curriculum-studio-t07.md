# Handoff: Curriculum Studio, ticket 07 (#1396), lesson page with signing

Branch `studio/t07` (worktree /home/claude/wt/t07), on main 917479412. Not pushed, no PR yet.

## What was built
- Engine `GET /studio/builds/{id}/lessons/{code}` (`engine/curriculum/studio_lesson.py`). It returns one lesson in
  Engage → Understand → Connect order, its objective beside its old names, unit, minutes and materials. It also returns:
  - code's checks, re-run over the lesson's words as they stand now: parts in order, minutes add up, no book before
    Connect, sums worked out by code (`lesson_maths`), the school's words. Lists come from the lesson skill's `lists.json`.
  - the checker's note: `checked_by` and "No fault found." (no note text is stored anywhere yet).
  - questions per level: `item_objective` by the `difficulty` table, a count and the first question as the example.
  - the queue: lessons waiting for a signature, oldest first, with this lesson's place, the oldest wait in days, and the
    lessons before and after it.
  - signing: mode, named signer, what the lesson waits for, whether this person may sign, and the version.
- Edit any line: `POST /studio/fixes` with step `lessons`, kind `answer`, change `{part, line?, text}`. `part` is a step of
  engage/understand/connect, or the outcome, misconception or response line. The real row changes, and one `curriculum_fix`
  row is added with before and after and `prompt_version` = the lesson's `made_by`. A signed or live lesson is refused (409).
- Sign: `POST /studio/lessons/sign {actor, build, lesson, version}` signs exactly one lesson. There is no sign-all route,
  and a test checks that.
  - Setting `curriculum.lesson.single_signer_until_educators` on: `lessons.sign_pre_educator` (now with optional `code` and
    `subject`) applies. Only the named signer can sign, and the lesson goes live marked pre_educator.
  - Setting off: new `lessons.sign_g2` applies. An educator who is not the named signer signs (`signed`). Then the named
    signer, if they did not sign it, countersigns (`live`).
  - Version = 1 + the number of fixes to the lesson. A stale version is refused (409), so the signature (signed_at against
    the fix log) shows which version was read. No migration.
- Web: `/setup/curriculum/studio/[id]/lessons/[code]` (drawing s5), plus the `signLesson` action. `saveFix` now handles
  lesson lines. Step 6's list links each lesson, and the Fixes tab shows a lesson's line.

## Seams and tests
- Engine API: `packages/engine/tests/api/test_studio_lesson_routes.py` (15 tests, each written red first).
- Web screen: `apps/web/tests/u1396-studio-lesson.spec.ts` (5 tests). Red first: 404, no page.
- `bin/check` green. u1392, u160, u14, m1-09 and u186 still pass.

## Left / not done
- The drawing's "Reword" ask (a model rewrites a part) is not built. It needs a model call through a prompt row.
- The new engine file is not in `tests/core.txt`, which is a protected test list, so it runs nightly, not on each PR.
  The orchestrator should add it.
- Not built: sending pre-educator lessons back to their educator when the setting is switched off (ADR 0200 item 4).
- Checker note text: the checker stores no note, so the page says "No fault found." for any checked lesson.
- Flaky, not this work: `tests/holdout/test_enrol_blank_birthday_hidden.py` errored once in a long run and passed alone.
