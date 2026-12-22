# ADR 0290: Reports from staff are numbered tickets in one list, from the console and the practice site

Status: accepted (Nimish, 22 Dec 2026: "a very clear way for them to directly start, that report a bug ... it's a bug or it's a feature
request, right, or a change ... they provide like a screenshot with expected changes, etc., and that gets logged as a ticket. And then that also
makes us easier for us to start taking in tickets sequentially")
Goal: none — proved by apps/web/tests/u289-staff-tickets.spec.ts, apps/web/tests/u70-report-a-problem.spec.ts and packages/engine/tests/test_feedback_rules.py
Screens: SO-staff-reports

## Context
Report a problem (ADR 0242) asked for words only, and no report had ever reached GitHub: the website needs a personal token in Vercel, and there
was no report on live to prove one is set. Three coordinators will now try everything out on the practice site (staging, ADR 0250). It has its own
database, which is built again before each demo, so a report kept only there would be lost.

## Decision
1. **What is it?** The form asks first: Bug, Change or Feature request. The two boxes then ask for what that kind needs. The screenshot stays as
   ADR 0242 made it. `question` is no longer offered.
2. **A number.** Each report is a ticket with the next number of one run for both sites. The live database gives it: at once on live, and when the
   report is brought over for one from the practice site.
3. **One list.** /setup/reports on the live console shows every report in ticket order, with its site. Whoever holds School setup reads it. Only a
   founder (owner) says Do it, Done, Not now or Reopen.
4. **The sync.** `bin/sync-reports` runs every half hour from GitHub Actions: practice reports and their screenshots join the live list; what waits
   becomes a GitHub issue; a closed issue closes its ticket and a founder's word reaches the issue (the later of the two wins); each number and
   state goes back to the practice site. It also runs before a practice school
   is built again, with the site stopped, and the rebuild does not go on unless every report written there is on the live list.
5. **GitHub's own token.** The issues are filed by the workflow, so nobody makes a personal token. Their author is `github-actions[bot]`, which only a
   workflow of this repository can be. The hourly pickup of ADR 0242 trusts that author, not the label. A token in Vercel still works, and is not needed.
6. **More an hour.** 30 reports a person an hour, not 5.

## Consequences
- The practice site's own data never reaches live: only what a person wrote in the form and the screenshot they chose.
- The public issue holds the words, never the picture, as before. The log of the run holds counts only.
- A number on the practice site shows within the hour, not at once.
- Two stay true from ADR 0242: a report's words are never changed or removed, and nobody is named, only their role and classes.

## Rejected
- The practice site writing straight into the live database: a password of live on a shared demo server.
- Numbers of its own for each site: two lists to work through.
- GitHub's issue numbers: they are shared with every pull request, and arrive late.
