# HANDOFF
**Updated:** 2026-12-06 (night) · **By:** coordinator (night brief) · **Branch:** plan/school-os-night
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## THE JOB: build School-OS M8 Family record, then M9 Fee account. Nothing else tonight.
Nimish is asleep and asked for substantial building, not fixes. Read `docs/loop/notes/school-os.md` (the whole brief) and ADR 0142.
Do the first line below that is not done; tick it here when its PR is merged.
- [ ] 1. `loop plan "School-OS slice F1 Family record, records and rules only, no screens. Brief: docs/loop/notes/school-os.md sections 3, 4, 7 and ADRs 0140-0142. Write the migration (add-only), GLOSSARY terms, the five scoreboard.json lines for slice family-record, and tickets with seeds."`
- [ ] 2. Build every F1 ticket (build, finish, review, merge).
- [ ] 3. `loop plan` slice F2 Fee account the same way (sections 3, 5, 7; ten lines, slice fee-account), then build its tickets.
- [ ] 4. `loop plan "Draw wireframes for the five School-OS screens in school-os.md section 6, laptop and phone, for Nimish's approval"`. Merge the drawings; never approve them.
- [ ] 5. Only if 1 to 4 are done: slice F3 Daycare records (activity, booking, the month's charge into the fee account), same rules.

## Rules for tonight
- Never stop for Nimish. A question only he can answer: take the careful, reversible answer, record it in an ADR, add one line under "For Nimish" below, carry on. End with NEEDS NIMISH only when no line above can move.
- PUBLIC repository: no rupee amount from the fee sheet, no count of children, no name or phone in git. Made-up bands and amounts in tests and seeds.
- A merge deploys to live and applies migrations. Add-only migrations; row level security on; no real data loaded on live.
- No site code for these slices until Nimish approves the wireframes. One `loop plan` at a time.
- Leave alone: S22 follow-ups, nightly reds, Grades 1-4 (PR 965), PRs 956 and 1003, issue #1004.
- This repo is on loop 0.8.6 from this change: 2 tries, `loop scoreboard` is the only "done", screen tests never measure layout.

## For Nimish (morning)
- Approve or change the drawings from line 4. Say go to load the real children sheet and fee sheet on live. Reverse anything in ADR 0142.

## Traps (don't repeat)
- Test DB: fresh per run (`create database X; bin/testdb fresh …/X`). A finish right after a browser run flakes the leak check.
- `loop ci` can say GREEN before a new push's checks register: check `gh pr checks` for pending before merging.
- Next free ADR: 0143. Next migration number: read `ls supabase/migrations | tail -1`.

## Other lanes: `git show a6ee33e33:HANDOFF.md` (S22 live, 8 spec reds to triage; nightly; Grades 1-4).
