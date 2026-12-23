# ADR 0294: The navigation rule, and the check that keeps it

Status: accepted (Nimish, 23 Dec 2026: "create a rule/principle thats always followed for any of future developments in the portal"). Amends
CLAUDE.md §4.
Goal: none, proved by docs/ux/nav/check.mjs and docs/ux/nav/jobs-walk.mjs in CI.

## Context
The console was mapped and scored on 23 Dec (docs/ux/nav). Clicks were mostly fine. What people could not do was act on a thing where they were looking at
it, because each feature had been given a page of its own as it was built. ADRs 0291 to 0293 put that right for families, children, classes, staff, tests
and the menu. Without a rule the next thirty features undo it, one reasonable page at a time.

## Decision
1. The rule, five lines, in `docs/ux/nav/README.md` and named in CLAUDE.md §4: a thing's actions are on its page; one home a thing; everyday jobs in two
   presses where possible and three at most; plain words and only what the job needs; no change makes an everyday job harder, and a new feature brings its
   own jobs to the list.
2. `docs/ux/nav/pages.json` lists every page under the one thing it is about, with that thing's home. `check.mjs` (the `web` job) names a page that is not on
   it, so whoever adds a page has to say first which thing it is about, and whether that thing has a home already.
3. `docs/ux/nav/ways.json` writes the presses each everyday job takes, for each role that does it. `check.mjs` names a job over its limit, longer than before,
   taken off the list, or given a looser limit. `jobs-walk.mjs` (`walk as everyone`) does each job that way on the change's own made-up
   school, and names the press that no longer works. Its first run, on the masked copy of live, called 13 of an educator's 26 jobs lost because nothing was
   waiting there that day; the made-up school always has a paper, a late fee and a question.
4. Both warn for now. They hold a merge once they have been green on ten pull requests in a row (`NAV_BLOCK=1`): a new check that is wrong stops everyone,
   which is what happened on 17 Dec (docs/runbooks/staging.md).
5. The measure is fixed from here: the jobs, their limits and the marking change only by an ADR, or one score could not be held against another.

6. The walks' founder holds what a founder holds on live (coordinator, head, owner), and their coordinator holds the coordinator role
   (`deploy/staging/walk_logins.py`, amends ADR 0276 §5). With fewer, some everyday jobs had no door in the walk and one on live.

7. That first run also found one true thing. The map had reached a child through the list of who is absent, so on a day before the register a founder needed
   four presses to a child's skills. The skills bar in a class's list now opens them (three, for any child), and the ways to a child's notes, care and report
   go through the search box in the bar, which finds any child from any page.

## Rejected
- Drawing the whole map on every pull request: about twenty minutes a role, for what the written ways prove in about one.
- A number each pull request must reach: a score can rise while one job someone does ten times a day gets worse. The jobs are held one by one.
