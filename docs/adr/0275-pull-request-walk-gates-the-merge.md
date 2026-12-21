# 0275 · Every pull request is walked on its own copy of staging before it can merge

Date: 2026-12-21 · Status: accepted (Nimish, 21 Dec 2026: "now that we have set up [staging], you should use that to run everything that
we develop so that everything gets tested as if it's like a real user and all these things are caught. And once you've resolved everything
is when it should move to the main.")
Goal: none — proved by the `staging walk` check on pull requests, and by branch protection requiring it

## Why
Staging (ADR 0250) and the layout sweep (ADR 0251) only ran after a merge, and never held anything; the sweep found breaks a day after they
were live. Staging's made-up school had 38 children with short names, so a long parent name overlapping on Families (PR 1765) showed only on
live. Agents could not sign in to staging (they will not type a password into a sign-in page).

## Decision
1. **A walk per pull request.** `ci.yml` jobs `walk as founder|coordinator|educator` (bin/ci-walk) build this change's own staging on
   the runner: the test database (bin/testdb, cached as the browser core's), the staging school (deploy/staging/seed_demo.py), the engine
   and a production build of the website. Each signs in as that member of staff and opens every page at 1440 and 390 px
   (docs/ux/layout-sweep.mjs); founder also opens every parent page through See as parent. A break fails the walk: text over text, text
   cut off or spilling, a page or table wider than its box, a wrapped number, date or header, and now a page that failed (server error,
   the error page, or "could not be found" from a link on another page). Screenshots with each break outlined are the run's artifact.
2. **Why not the one staging server.** Ten open pull requests carry ten sets of migrations; one shared database cannot hold them, and a walk
   of one PR would read another's half-applied change. The runner's copy is the same school, the same build and the same servers, made fresh
   for each PR. The server is still walked after every merge (layout.yml) and stays the place Nimish clicks through.
3. **No secret, no typed password.** bin/ci-walk makes the demo staff's password for the run (`openssl rand`) and hands it to the sweep in
   its environment. Nothing is held in GitHub secrets and no agent signs in by hand.
4. **The school is live-sized and awkward.** seed_demo.py: 144 children over the nine grades (live, 21 Dec), mostly one-child families,
   and first the longest names a Pune roll holds (four families, one of four children, one with no father on file) plus two long staff
   names. Made up, never copied from live (recommended to Nimish on 21 Dec; a masked live copy is the other option, his call).
5. **It blocks the merge.** `staging walk` (the one pass or fail; "skipped" passes when the plan leaves the browser and engine out) is a
   required status check on main, beside `loop-guard` and `loop-tests`. It started non-blocking and was made required only after it had
   run green on main's own pages (the lesson of 17 Dec: a new gate holds nothing until it has passed once).
6. **Not covered.** Clicking each main action (the browser core's tests do that), a real parent signing in by WhatsApp link (See as parent
   is the same pages, read-only), rows staging does not seed yet (papers, tickets; lessons with PR 1767).
