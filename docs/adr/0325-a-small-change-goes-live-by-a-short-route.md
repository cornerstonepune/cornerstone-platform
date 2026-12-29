# ADR 0325: A small change goes live by a short route

Status: accepted (Nimish, 29 Dec 2026: "ensure that these changes then don't keep on undergoing some massive lists of CI tests ... Make sure that that process
is also fast and efficient")
Goal: none — proved by packages/engine/tests/test_ci_plan.py, test_ci_since.py and test_gates.py. Amends ADR 0275 (one walk job, not four) and the rule of 17 Nov
that every merge runs both cores.

## Why
Measured on 24 to 29 Dec: a change took an hour or more from ready to live, and little of it was testing.
- The saved test database never once worked. It was saved under another key than the one asked for, so each run built it again, 5 to 6 minutes in four jobs.
- The website's own short lane was never taken: the handoff note every pull request must leave was not on the list of documents.
- The engine's core ran twice on every pull request (`engine core` and `loop-tests`), even for a change to a colour.
- GitHub runs 20 jobs at once for us. A pull request started 14, so jobs waited 2 to 11 minutes each, some of them for a 4 second job that only said yes.
- After the merge both cores ran again on files the pull request had just been tested on.

## Decision
1. **The website alone** (pages, looks, their drawings and notes): types, lint, build, the browser core, the walk of every page as three roles, and the engine's tests
   that read the website. Not the rest of the engine's, which it cannot move.
2. **Money, sign-in, access, anything written to the database, and the site's set-up keep the full core**, whatever else is in the change (`WEB_CAREFUL` in
   `bin/ci-plan`, and any file of server actions). So do the engine, the schema, the seed's code, `bin/` and `.github/`.
3. **A merge is not tested twice.** If its pull request passed on the very same files, on top of a green main, the merge is built and checked only. Otherwise it is tested by
   its files, counted from main's last commit that passed (`bin/ci-since`), so a red or unfinished merge is always tested again with the next one and cannot reach live behind it.
4. **One walk.** The three roles walk side by side on one runner, three pages at a time each. The everyday-jobs walk warns, as before, on its own runner, and nothing waits for it.
5. **The engine's core of a pull request runs once**, in `loop-tests`, the check that is required.
6. A check with nothing to say is skipped, which passes. The whole suite takes at most 9 runners at a time, so it no longer stops everyone else.

## What does not change
The whole suite still runs every night on everything merged. The practice site still comes before live. Every page is still walked before a merge. No test is removed.

**A page opened again (29 Dec 2026).** With three roles side by side the first walk reported `/make` as "could not load" for the educator only, while the
database log showed the same skill query from several pages at once taking 2 to 5 s. So each role opens two pages at a time, and a page that could not load is
opened once more: if it then loads the run carries a warning naming it, and if it fails again the walk is red. The cost is honest: a page that fails now and
then is a warning here, not a stop.

**Marking a draft ready starts nothing (29 Dec 2026).** A draft and a ready pull request run the same tests, so the run that "ready for review" started tested the
same files a second time. It was also the newest run on the commit and still going at the merge, so `bin/ci-since` could never call the merge proved.
