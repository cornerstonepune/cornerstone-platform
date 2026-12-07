# HANDOFF
**Updated:** 2026-12-07 · **By:** planner (#1027 re-ticket) · **Branch:** plan/f1-family-page-groundwork
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## THE JOB tonight: School-OS M8, M9, M10, whole vertical stack, screens included. Nothing else.
Nimish is asleep. He wants to see it working on the real data in the morning. The whole brief is `docs/loop/notes/school-os.md`
(read it first, every session; section 1 holds the hard rules) with ADR 0142. Do the first line not ticked; tick it here when merged and done.
- [x] 1. (plan/school-os-f1, ADR 0143) `loop plan "School-OS slice F1 Family record, per docs/loop/notes/school-os.md sections 1 and 2 and ADR 0142: add-only migration, GLOSSARY, the five scoreboard.json lines, the import command, drawings SO-families and SO-family, tickets with seeds (one screen, one ticket)."`
- [x] 2. (DONE 7 Dec: #1024, #1025?, #1026, #1027 merged; import run on local `schoolos`) Build every F1 ticket: #1024 import (rule + import) and #1025 checks (engine, parallel); #1026 SO-families and #1027 SO-family
  (web, parallel; seeds `plan/t<N>`, shared rows `apps/web/tests/family-rows.ts`).
  7 Dec fixes (plan/school-os-f1-fixes): #1026 failed CI only because the page read `pii.child` (site runs as `app_web`); ticket now says `pii.read_child`, and local
  Playwright runs the site as `app_web` too. #1024 failed review: ADR 0143 items 10-13 (+ reason `two_families`), five hidden tests on `plan/t1024`. Both re-build from their seeds.
  Seeds: `plan/t1024` has 6 new hidden tests (PR 1030's code: 16 old pass, 6 new fail), rebased on main after #1031 merges; `plan/t1026` tests unchanged, rebased too.
  Core budget (7 Dec): main's browser core is 120/120, so PR 1035 failed at 124. Seed `plan/t1026` now takes u90's 15 colour-only checks
  out of @core (still in the full suite) and folds u145-no-class into u145-families test 1: 108. #1027 (+3) must build after #1026 merges: 111.
  Coordinator: merge `plan/t1026` into the build branch of PR 1035 (or rebuild); the builder's tick lines changed (issue #1026).
  #1024 second review (PR 1037): the import read/wrote `pii.child` directly; live `app_engine` can't. Migration 20270225110000 adds logged
  `pii.match_child` / `pii.add_child` (ADR 0143 items 14-16: also a child already in another family stays and is listed `two_families`;
  birthdays read for ages 1-10, `people.py` AGE_YEARS). Ticket #1024 rewritten (steps 4, 8, 8b, 9; files 4, budget 440). Seed `plan/t1024`:
  3 new hidden tests, red on PR 1037's code (permission denied / no line / dates_unread 1); 22 others pass on it.
  #1024 CI (PRs 1042, 1043) failed `..._another_family_stays_and_is_listed` twice: the plan's fault. Step 6a sent a row with new numbers to its
  child's old family (ADR item 10 is only for no readable mobile), so 8b never fired. Issue #1024: 6a narrowed, 8b has the exact insert. Test is right; seed `plan/t1024` rebased on main.
  Next for #1024: one fresh build from `plan/t1024` (or the builder re-reads steps 6a/8b on its branch; the fix is in `importer.py` only).
  Next: coordinator closes PRs 1029/1030 and runs `loop build 1026` and `loop build 1024` fresh (#1026's escalated label removed). Then on the local `schoolos` database (brief rule 10): `engine family import` dry run, then for real; counts only.
- [ ] 3. (7 Dec 13:15 IST: ALL F2 code merged and deployed, #1048-#1054; live data load pending; see "Fee portal thread") F2 Fee account PLANNED and SEEDED (ADR 0144). All seven seeds proven 7 Dec: red on the skeleton/main, green on a throwaway reference not committed: `plan/t1048` fee maths 16, `plan/t1049` raise charges 14 (fixed `fee_rows.lines()` order; no-school-year test), `plan/t1050` pay-in-full + account checks 18, `plan/t1051` bank tally 9, `plan/t1052` SO-fee-desk 3, `plan/t1053` SO-fees 3, `plan/t1054` SO-bank-tally 3 (one @core a screen: browser core 108 -> 111, 114 with #1027). BUILD ORDER: `loop build 1048` and `1051`, `1052` and `1053` now (parallel) -> after #1048 merges `1049` and `1050` (parallel) -> after #1051 merges `1054`. Each issue's first step is `git merge --no-edit plan/t<N>`; issues carry builder traps (complexity map: split into helpers; `db.one`; no `required` on note fields). Then on `schoolos` after the F1 import: `bin/engine fees raise 2027-28 --dry-run`, then for real; counts only; no payment invented.
- [ ] 4. F3 parent desk PLANNED and SEEDED (ADR 0145; migration 20270227090000 + pii doors + access tests on main via the plan PR). Tickets: #1062 engine (outside route `POST /desk/requests`, `engine desk check` x7), #1063 SO-parent-home + parent sign-in (emailed link, cookie `cs_parent`, proxy), #1064 SO-parent-request, #1065 SO-requests (office list, answer and close). Seeds `plan/t<N>`, each proven red on the skeleton and green on a throwaway (see each issue). BUILD ORDER: `loop build 1062`, `1063` and `1065` now (parallel) -> after #1063 merges `1064`. One @core a screen (browser core +3; check 120 before merging). Then `bin/engine desk check <name> --db .../schoolos` for the seven lines. Nothing is ever sent to a real parent: no link is asked for on `schoolos`.
- [ ] 5. `loop plan "Write docs/loop/notes/parent-desk-setup.md per school-os.md section 5"`.
- [ ] 6. `loop scoreboard`, `loop shots` of each SO- screen against `schoolos`, the live-load commands, and the five-line report in "For Nimish" below.

## State 7 Dec, later (coordinator)
- F1 code all merged (#1027 SO-family = PR 1056, after 2 reviews). Scoreboard family-record lines stay NOT LIVE until a production release + live import (his go).
- `schoolos` (local, port 54329) has the 2 academic years (2026-27, 2027-28 inserted by hand: fresh bin/testdb has none) and the real children file imported
  from `~/schoolos-data/children.csv` (made from the xlsx with /tmp/tools/x2c.py, stdlib only). Counts: 131 families, 265 parents, 133 children placed 2027-28,
  10 daycare_only exceptions (rows 7,14,51,95,96,97,111,116,129,134), dates_unread 1 (a fix ticket if it matters). Re-run is idempotent (0 new).
- NEXT: build F2 tickets #1048-#1054 in the order in item 3 (`loop build N`; seeds `plan/tN`). Then F3 plan, parent-desk note, shots.
- Unverified: #1025 checks status (not re-checked this session); reviewer's non-blocking notes on PR 1056: 55P03 lock timeout uncaught in families/[id]/actions.ts, unused `thisYear()` in data.ts, 'to fix' children (no next-year row) have no Correct button.
- Traps new: `loop finish` fails with 'port 8932 already used' if an earlier killed run left a server: `lsof -ti tcp:8932 | xargs kill`, rerun (not an attempt). Hidden web specs are NOT run by CI on ticket PRs (browser shards skip): run `npx playwright test --project=steps <visible> holdout/<hidden>` yourself before merge (needs real copy of node_modules + venv link in a worktree). A PR goes BEHIND when main moves: `gh pr update-branch`, wait CI, merge at once (no auto-merge).
- Run `loop plan` / `loop finish` with background + wait for notification; the 10 min tool limit kills them.

## Fee portal thread (cloud session), 7 Dec 13:15 IST
- F2 code all on main and live: engine #1050 (PR 1069), #1025 (PR 1061), #1049 (PR 1067), #1051 (PR 1060); screens #1052 SO-fee-desk (PR 1071, a54261684),
  #1053 SO-fees (PR 1072, 03c9806be), #1054 SO-bank-tally (PR 1090, c022df702). Each merged alone; ci, migrate live, deploy engine and the `live database` status green after each (last 07:36 UTC).
- #1054 took 3 attempts (2 failed reviews, Fable rescue) plus a CI fix: `sql` at module scope broke `next build` with no database (LESSONS 2026-12-07).
- LIVE DATA LOADED 7 Dec 10:30-10:43 UTC, by Nimish in Terminal on his Mac (worktree /tmp/live-load; the Mac's Claude auto-mode guard refuses live.env, so Claude gives paste blocks):
  36 live children (assessment records, mostly first name only) renamed to the children file's spelling first (match script: project files loop-cloud/match_live_children.py),
  then `engine family import`: 131 families, 265 parents, 72 children linked, 61 new, 10 daycare_only exceptions; birthdays copied onto linked children (the import does not);
  `fees raise 2027-28`: 133 charged, 411 lines, 12 sibling, owed 18344500. Office to fix 2 birthdays (one blank, one out of range). NEXT: payments already received
  (fee desk, or a bulk loader if many: not built); `loop scoreboard` with live_env; follow-up ticket: the import should fill a matched child's missing birthday.
- Cloud cannot reach console.cornerstoneschool.in (proxy 403); post-merge proof from cloud is the runs + statuses above. /health is open since PR 1085.
- Follow-up tickets to plan (reviewer notes, none blocking): `check.url()` refuses only 127.0.0.1/localhost for live; a resolved top_grade/daycare_only/two_grades exception leaves next-year and exceptions-listed FAIL;
  no "this year" between school years; fee screens compare one plan's charges with `fee_account.paid` across all plans (wrong from the second fee year); SO-bank-tally Confirm does not post the payment it showed;
  upload notice hides `unread`; u149 spec assumes its row is on page 1 (fails on a reused DB).

## Desktop coordinator, 7 Dec 08:10 (context full; a fresh session takes over)
- Scoreboard: `loop scoreboard` reads 0 live, 0 built. #1025 (the family check commands) was skipped overnight; built 7 Dec, PR 1061: merge when green, then lines 1-5 should read BUILT against local `schoolos`.
- Fees (track A, the runner `~/cornerstone/private/night-run.sh` in the terminal): #1048 merged; #1051 PR 1060; #1049 and #1050 building; screens #1052-#1054 not started.
- F3 parent's page: a planner was started 07:45 (plan/school-os-f3). ON HOLD for building: Nimish wants to discuss the parent desk first. Read `docs/loop/notes/parent-desk-discussion.md` (his words, the WhatsApp tool survey, the proposal, open questions). Do not build F3 tickets until he agrees; line 4 of the queue waits.
- Nimish asked for a finer scoreboard: each slice as a milestone with sub-milestones (plan, back end, screens, data, live), computed, not typed. Not built; needs a loop change. Until then report it by hand from ticket states.
- Trap: `loop plan` run from `.loop/wt/<anything>` works in the MAIN checkout (loop `root()`), so a planner and the runner share one folder. A real second track needs its own clone.
- Live has no family or fee data: this Mac cannot reach the live database. Needs Nimish.
- He does not want analogies when a failure is reported. Plain facts, scoreboard first.

## Nimish, 7 Dec ~08:30: decisions (full text: docs/loop/notes/parent-desk-discussion.md, last section)
- GO for LIVE: load the real families and parents' numbers on live; build everything at console.cornerstoneschool.in; nothing left only on this Mac; test on live data. UNBLOCKED 7 Dec: `~/cornerstone/private/live.env` holds `LIVE_DATABASE_URL` (session pooler); a read-only test connected (197 migrations, newest 20270226090000, family table present). Load it with `set -a; . ~/cornerstone/private/live.env; set +a`; never print it.
- Parent tickets: seen and answered by educator, coordinator, principal (grievances too); assignable; topics open-ended. Do NOT build ticketing: reuse check for an open-source one first. F3's tickets (plan/school-os-f3) must be re-read against this before any build; scoreboard line 22 changes.
- Sending follows access: educator to own class, coordinator to their sections, whole school by whole-school access.

## Rules for tonight
- Never stop for Nimish. A question only he can answer: take the careful, reversible answer, write it in an ADR, add a line under "For Nimish", carry on. End with NEEDS NIMISH only when no line above can move.
- Two lanes at once where files do not overlap (a screen ticket beside a rules ticket). One `loop plan` at a time.
- Leave alone: S22 follow-ups, nightly reds, Grades 1-4 (PR 965), PRs 956 and 1003, issue #1004, every screen that exists today.
- loop 0.8.7 here: 2 tries then one rescue; `loop scoreboard` is the only "done"; screen tests never measure layout; `SO-*` screens are waived (drawing first, his approval after).

## For Nimish (morning)
- (sessions add: what is LIVE, where to click, what was not checked, what needs him)
- F1 (ADR 0143, his to reverse): families joined by ANY parent's mobile (131, not the brief's 135: 4 sibling pairs list parents
  in the other order); a daycare-only child is on the exceptions list, not made a child; the office = Setup's 'everything' group.
- Unverified: the file's date format. The import reads 5 formats; the dry run's `dates_unread` says if it misses (then a fix ticket).

## Traps (don't repeat)
- Test DB: fresh per run (`create database X; bin/testdb fresh …/X`). A finish right after a browser run flakes the leak check.
- `loop ci` can say GREEN before a new push's checks register: check `gh pr checks` for pending before merging.
- `.env` `DATABASE_URL` is the LOCAL database. No session can reach live's data; a migration reaches live only through the merge (migrate.yml).
- Next free ADR: 0144. Next migration after 20270225120000. Local Playwright now logs in as `app_web`/`app_engine` (passwords ci-web/ci-engine, set by `bin/testdb`); a DB built before 7 Dec needs `alter role … password`.
- A new table: `bin/engine live rules --write` (rules.json) and, if the website writes it, `WEB_WRITES` in test_roles.py; a function granted to `app_web`, `WEB_CALLS` there. A plan PR touching
  `apps/web` needs a `Screens:` line. A new FK to `campus` must cascade (hidden tests delete campuses). A browser test never deletes a `child` (evidence is append-only): it sets `active = false`.
- F1 seeds branch from plan/school-os-f1: after #1028 merges, rebase each `plan/t1024…t1027` onto main. Merge #1026 before #1027. Next migration: after `ls supabase/migrations | tail -1`.

## Other lanes: `git show a6ee33e33:HANDOFF.md` (S22 live, 8 spec reds to triage; nightly; Grades 1-4).
