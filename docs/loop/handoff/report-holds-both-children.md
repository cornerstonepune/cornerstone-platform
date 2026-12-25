# The reports hold both children who share a roll number
- Same cause as `check-opens-the-exact-paper.md`: a child who moved class can share a roll number with a child of the class the paper was given to. `loadReport` kept one paper a roll number, so one of the two was missing from the class report and the printed reports, and their own report and parent note opened as the other child's.
- Now it keeps one paper a child. A report's address gets `?child=<child id>` where two children share the roll number, and always from the parent notes list and after signing a note; every other address is unchanged. Where a line lists roll numbers, a shared one carries the name: "Sr. No. 1 (Rishaan)".
- An old address with no child in it, on a shared roll number, opens the signed-off paper first.
- Test: `apps/web/tests/u303-report-holds-both-children.spec.ts`. No stored mark, note or record changes.
- Everyday jobs (`docs/ux/nav/jobs.json`): reading a class's results and signing a note take the same presses as before.
