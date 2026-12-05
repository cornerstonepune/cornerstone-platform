# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/t1006-no-self-skip (from main 83bd41ae4)
**Note:** the coordinator's fuller handoff is on the local branch plan/science-resources (unpushed).

## #1006 — u107's self-skipping pictures test removed (ADR 0106, ADR 0139)
- Deleted `pictures of My day at 1440 and 400 px for the pull request` and its comment from
  `apps/web/tests/u107-my-day.spec.ts`, plus the `node:path` import only it used. The pictures stay in `docs/notes/img/cp69-my-day-*.png`.
- Proved: `tests/test_gates.py::test_no_browser_test_can_skip_itself` 1 passed; `tsc --noEmit` reports nothing for u107.
- No ADR: PROJECT.md and the test lists are unchanged (one test removed inside a spec, as ADR 0139 planned).
- Unverified: u107 itself was not run in a browser (the nightly runs it).

## Next
- Coordinator: `loop run-ticket 1004`, `loop run-ticket 1005`. Nightly is green only after both and this PR.
- Local main has an uncommitted wireframe-approvals change (S22 re-approval 2026-12-05) left untouched; it is Nimish's.
