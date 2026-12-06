# HANDOFF
**Updated:** 2026-12-06 · **By:** planner (Opus 5.5, S22 fold job) · **Branch:** plan/s22-fold-adr
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## ONE JOB: S22 Check screen redraw (ADR 0138), build and get it live. Nothing else.
- A = #1010: MERGED (PR 1013).
- B = #1012 (answers line, u141): built, not merged, no PR open yet. Finish it, CI, reviewer, merge.
- C+D+E = ONE ticket #1017 (ADR 0138 amendment; #1015 and #1016 closed into it). Seed `plan/t1017` pushed: B's, C's and E's seeds + main
  merged, plus new u144 specs (D, visible + holdout), a u140 twin case and the `aReadPaper` fix (sets `capture.qr_read`).
  Budget files<=8 lines<=330. Build it only after B merges (`loop run-ticket 1017` merges main into the seed).
- Proven red on plan/t1017 (nightly_t DB): every u144 test (visible 5, hidden 5) and the u140 twin case (next-back led to itself, CSU140T1).
  u140:57 QR test: red with main's fixture ("read, but it is another copy's"), green with the fix. u142/u143 were proven red by their seed planners.
- Not verified: the `qr_read` fixture change against the other specs that use `aReadPaper` (u135, u136, p6, s4, p61, inventory-*). Run them before merging #1017.
- Before merging #1017 the coordinator runs (not @core): u140-u144 visible + holdout, u135, u136, u137, u78, u96, u76, u50, u61, s4, p6, u3, u79.

## Traps (don't repeat)
- One screen change = one ticket (LESSONS 2026-12-06). Don't split S22 work again.
- Local test DB `postgres` on 54329 is stale: use TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/nightly_t.
- loop 0.8.4 may drop ticket files with ( ) [ ] in their paths; if finish says "ignored files outside the ticket", stop:
  nimishshah1989/loop PR 10 must be merged and installed (Nimish's OK needed).
- Don't put the words "git commit" in a `loop plan` job text: the main-branch hook refuses the command.
- Never two `loop plan` jobs at once (they share the main checkout).

## After B and #1017 merge
- `loop-release`: staging, Nimish's go, production; check the Check page live on the G3 Week 44 paper.

## Other lanes (not this job; see `git show 14c3b49f0:HANDOFF.md`)
- Nightly #1004/#1005/#1006; Grades 1-4 curriculum chain (ADRs 0126-0129, Gate 0 PR 965 needs Nimish's go). Next free ADR: 0140.
