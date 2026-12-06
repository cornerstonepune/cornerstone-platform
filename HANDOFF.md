# HANDOFF
**Updated:** 2026-12-06 · **By:** coordinator (Opus 5.5, S22 job) · **Branch:** plan/handoff
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## S22 Check screen redraw (ADR 0138): LIVE in production
- Merged: A #1010 (PR 1013), B #1012 (PR 1019), C+D+E folded #1017 (PR 1021, merged by Nimish himself despite local spec reds).
- Production: Vercel deploy of 002014d56 succeeded; https://console.cornerstoneschool.in. No migrations in this job.
- Live check, G3 Week 44 paper (read-only, no answer marked or signed): rolls 1 (signed off) and 2 (18 waiting), at 1470px.
  Works: sections 1-4 in order; Paper details incl. QR "belongs to this assessment", Previous/Next paper back; photo toolbar
  pages · − 100% + Fit ↻ ⤢ (Page 2 swaps the picture, ↻ turns it); rows by page ("Page 1 · questions 1–4d") when nothing waits,
  "18 need your eye" / "8 read and marked" when some wait; waiting count as a wait-coloured tag; reason under each waiting row;
  section 4 by-skill bars, quiet line on a signed-off paper, links "The assessment" / "The next paper to check";
  "All correct: sign off" disabled while answers wait; ⋯ on a signed-off row offers "Correct this answer".

## Next ticket candidates: specs red on PR 1021's head (fresh DB s22b, --workers=1; 107 passed, 14 failed, 3 known main reds)
Not seen broken live, but each needs a writing or phone action I did not take on real data. Triage was stopped; layer unknown.
1. u144:79 + holdout u144: after the last paper back is signed off, section 4 lacks "2 of 2 papers back are signed off · 1 not back".
2. u136:98: after the last paper back, the next URL went to roll 2, expected roll 3.
3. u141:80: one waiting row should read "1 waits for the educator: Reading correct or Blank on it" (and the "?"-typed case).
4. u142:32: photo tools lacked "100%" in the test (live shows 100%: likely test-side). holdout u142: `[data-page-not-found]` not shown.
5. u61:105/130: `a[data-page-full] img` gone (C changed the photo markup; live page tabs work): likely u61 is stale.
6. u135:166 phone: picture stays at the top (777px off) vs #1017's "photo not sticky on a phone". Phone not checked live.
7. u137:322: clicking ⋯ › Correct this answer timed out in the test (live menu opens; the click-through was not tried).
8. u96:77: expects leads in the DetailPanel; #1017 moved them to section 4 by design: likely u96 is stale.
- Known main reds, not S22: u78:282, s4:375 (stale /today route), u79:73. Log: scratchpad run1017.txt (gone after reboot).

## Traps (don't repeat)
- Test DB: fresh per run (`create database X; bin/testdb fresh …/X`). Browser runs leave rows that make engine test_people's
  `school` fixture wipe them and fail the leak check with negative counts: a finish right after a browser run flakes.
- `loop ci` can say GREEN before a new push's checks register: check `gh pr checks` for pending before merging.
- Builders have no node_modules: nothing browser-side is verified until the coordinator runs the non-core specs.
- One screen change = one ticket (LESSONS 2026-12-06). Never two `loop plan` jobs at once.

## Other lanes (not this job; see `git show 14c3b49f0:HANDOFF.md`)
- Nightly #1004/#1005/#1006; Grades 1-4 curriculum chain (ADRs 0126-0129, Gate 0 PR 965 needs Nimish's go). Next free ADR: 0140.
