# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/s22-redraw-tickets

## S22 Check redraw: ticket A made (#1010), seed pushed, red NOT yet proved (stopped at the context budget)
- Done: issue #1010 "Check page: section 1, Paper details (S22 redraw A)"; seed `plan/t1010` (89d7d763e, pushed): visible
  `apps/web/tests/u140-check-paper-details.spec.ts`, hidden `apps/web/tests/holdout/u140-check-paper-details.spec.ts` (first file in
  that folder), old-spec edits per ADR 0138 (u76:116 region "Paper details" + full dt list; u78:285/291/295; s4:281-286). eslint clean.
- Next (A): prove red on `plan/t1010`. A test DB was being built into a separate database `plan_t1010` on the container
  (`bin/testdb fresh postgresql://postgres:postgres@127.0.0.1:54329/plan_t1010`; the `postgres` DB is not empty, so `fresh` fails on it).
  It finished (exit 0) after the stop. In apps/web: `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/plan_t1010 npx playwright test
  --project=steps u140-check-paper-details`. Expect every u140 test red on the missing "Paper details" region. If an assertion is red
  for a fixture reason instead, fix the spec on the seed. Web deps: `npm --prefix apps/web ci` (npm lockfile, not pnpm) was run.
- Unproved guesses in the specs: band words "Grade 2"; legacy worksheet copies count as "back" with `Paper n of 3 back` (u135 shows
  this holds); `confirm_results` makes the stage "signed off".
- Plan PR #1011 (this branch) is open, not merged: `loop ci 1011`, merge when green.
- Then B, C, E, D in that order, same recipe (ADR 0138 "Ticket design"). B–D build on earlier tickets' code.
- **Blocked:** Nimish's S22 approval (design/approved.json) is still unsaved in the main checkout; the planner may not commit it.
  Coordinator: have Nimish approve S22-check-answers again himself. Never revert it.
- Builders' shell refuses `(` `)` `[` `]`: they edit bracketed paths with the Edit tool only (#999); #1010 says so.

## Tests
- eslint on the 5 spec files: clean. Playwright: not run yet (DB build in progress at stop).

## Don't repeat
- Don't commit design/approved.json from a planner session: the guard blocks it.
- Don't run `bin/testdb fresh` on the `postgres` database: it is not empty. Use a new database.
- Don't read the Check page files whole again: the Ticket design names the lines that matter.
