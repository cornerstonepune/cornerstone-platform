# HANDOFF
**Updated:** 2026-12-05 (late night) · **By:** coordinator (Opus 5.5, session 0106d4df, S22 job) · **Branch:** plan/handoff-1205
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## ONE JOB: S22 Check screen redraw (ADR 0138), build and get it live. Nothing else.
- Design: ADR 0138 "Ticket design" (lines 53-89) splits it into 5 tickets, a chain: A -> B -> C and E -> D.
- A = issue #1010 (Paper details, page.tsx), seed plan/t1010. BUILT (commits 225d160c6, 58438cdee in .loop/wt/1010).
  PR 1013 opened; local checks pass; CI RED only on loop-guard "S22-check-answers: wireframe changed after approval" = the uncommitted approval below.
  After Nimish commits his approval and #1011 merges: `gh pr update-branch 1013`, `loop ci 1013`, reviewer, merge.
- B = issue #1012 (answers line, u141), seeded; build after #1013 merges. PR #1011 has a newer handoff commit 074502e64: `loop ci 1011` before merging.
  C, E, D: not ticketed. Plan ONE ticket per `loop plan` call (a planner that reads all four S22 files hits its 150k budget before ticketing).
- Plan PR #1011 (ADR 0138 ticket design + handoff, branch plan/s22-redraw-tickets): CI GREEN, not merged; merge it once the B planner is done pushing.

## BLOCKED ON NIMISH: his S22 approval is not in git
- His `loop approve S22-check-answers` (5 Dec, hash b7456157274f2f10) is only in the main checkout's working copy of the approvals file.
  The loop guard refuses any Claude commit carrying that file, so CI's Screens check will fail every S22 ticket PR until he commits it.
- He runs, in his own terminal in cornerstone-platform (on branch plan/s22-redraw-tickets):
  `git add design/approved.json && git commit -m "Nimish approves S22 redraw" && git push`. Never discard or stash it.

## Traps (don't repeat)
- Local test DB `postgres` on 54329 is stale: run finish with TEST_DATABASE_URL=.../nightly_t.
- loop 0.8.4 may drop ticket files with ( ) [ ] in their paths; if finish says "ignored files outside the ticket", stop:
  nimishshah1989/loop PR 10 must be merged and installed (Nimish's OK needed).
- Don't put the words "git commit" in a `loop plan` job text: the main-branch hook refuses the command.
- Never two `loop plan` jobs at once (they share the main checkout).

## After all five merge
- `loop-release`: staging, Nimish's go, production; check the Check page live on the G3 Week 44 paper.
- Nightly tickets (#1004 parked, #1000/#994/#988 nightly issues) are NOT part of this job.
