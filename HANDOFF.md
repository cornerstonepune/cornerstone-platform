# HANDOFF
**Updated:** 2026-12-06 (night) · **By:** coordinator (night brief) · **Branch:** plan/school-os-night
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## THE JOB tonight: School-OS M8, M9, M10, whole vertical stack, screens included. Nothing else.
Nimish is asleep. He wants to see it working on the real data in the morning. The whole brief is `docs/loop/notes/school-os.md`
(read it first, every session; section 1 holds the hard rules) with ADR 0142. Do the first line not ticked; tick it here when merged and done.
- [ ] 1. `loop plan "School-OS slice F1 Family record, per docs/loop/notes/school-os.md sections 1 and 2 and ADR 0142: add-only migration, GLOSSARY, the five scoreboard.json lines, the import command, drawings SO-families and SO-family, tickets with seeds (one screen, one ticket)."`
- [ ] 2. Build every F1 ticket. Then on the local `schoolos` database (brief rule 10): `engine family import` dry run, then for real; counts only.
- [ ] 3. `loop plan` slice F2 Fee account (sections 1 and 3: seeds from the two fee PDFs, ten lines, drawings SO-fees, SO-fee-desk, SO-bank-tally, tickets). Build them. Then raise the 2027-28 charges on `schoolos`.
- [ ] 4. `loop plan` slice F3 parent's page and requests (sections 1 and 4: seven lines, drawings SO-parent-home, SO-parent-request, SO-requests, tickets). Build them.
- [ ] 5. `loop plan "Write docs/loop/notes/parent-desk-setup.md per school-os.md section 5"`.
- [ ] 6. `loop scoreboard`, `loop shots` of each SO- screen against `schoolos`, the live-load commands, and the five-line report in "For Nimish" below.

## Rules for tonight
- Never stop for Nimish. A question only he can answer: take the careful, reversible answer, write it in an ADR, add a line under "For Nimish", carry on. End with NEEDS NIMISH only when no line above can move.
- Two lanes at once where files do not overlap (a screen ticket beside a rules ticket). One `loop plan` at a time.
- Leave alone: S22 follow-ups, nightly reds, Grades 1-4 (PR 965), PRs 956 and 1003, issue #1004, every screen that exists today.
- loop 0.8.7 here: 2 tries then one rescue; `loop scoreboard` is the only "done"; screen tests never measure layout; `SO-*` screens are waived (drawing first, his approval after).

## For Nimish (morning)
- (sessions add: what is LIVE, where to click, what was not checked, what needs him)

## Traps (don't repeat)
- Test DB: fresh per run (`create database X; bin/testdb fresh …/X`). A finish right after a browser run flakes the leak check.
- `loop ci` can say GREEN before a new push's checks register: check `gh pr checks` for pending before merging.
- `.env` `DATABASE_URL` is the LOCAL database. No session can reach live's data; a migration reaches live only through the merge (migrate.yml).
- Next free ADR: 0143. Next migration: after `ls supabase/migrations | tail -1`.

## Other lanes: `git show a6ee33e33:HANDOFF.md` (S22 live, 8 spec reds to triage; nightly; Grades 1-4).
