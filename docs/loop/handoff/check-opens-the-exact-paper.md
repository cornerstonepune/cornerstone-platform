# Check opens the exact paper
- Live, 25 Dec 2026: "Check 17 answers" (Grade 3, 29 Oct) opened another child's signed-off paper. A paper's address is its assessment and roll number, and the roll is the child's own today: a child since moved to Grade 4 is Roll 1 there, as a Grade 3 child is.
- `copyHref` (`apps/web/lib/assessment-ui.ts`) adds `?copy=<paper code>` where two papers of one assessment share a roll; every other address is unchanged. `paperScreensOf` and `paperScreenOf` do the same for links from a child's page and My day. `answerHref` opens a paper at an answer, which names the copy by itself.
- Test: `apps/web/tests/u302-check-opens-the-exact-paper.spec.ts`. No stored mark or record changes.
- Everyday jobs (`docs/ux/nav/jobs.json`): checking answers takes the same presses as before.
- Not done: the class and child reports still hold one paper a roll number (`loadReport`, `lib/queries-assessment-report.ts`), so one of two such children is missing from the report. Needs its own change.
