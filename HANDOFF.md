# HANDOFF
**Updated:** 2026-12-06 · **By:** planner (Opus 5.5, #1017 amendment job) · **Branch:** plan/s22-b-leftovers
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## ONE JOB: S22 Check screen redraw (ADR 0138), build and get it live. Nothing else.
- A = #1010: MERGED (PR 1013). B = #1012: MERGED (PR 1019).
- C+D+E = ONE ticket #1017. Seed `plan/t1017` now has main (with B) merged in (u135 conflict kept the seed's E version) and B's
  leftovers (ADR 0138 "Ticket B, measured"): the waiting count as a wait-toned Tag `[data-waits]`; the line says "type the number or press
  Blank" for rows whose tag says "Type a number" (mixed: "… on {n}, … on {k}"). Budget raised to files<=8 lines<=350.
- This plan PR puts on main: ADR 0138 amendment, u137:66 rule (rows that wait are two lines, per R1/R2: one height per kind, <=60px,
  reasons one height), hidden u141:60 fixed (it read a row the first serial test had said blank), and a hidden guessed-row check.
  Proven green on main's code: u137 + u141 visible + hidden, 20 passed (fresh s22_t).
- Proven red on plan/t1017: visible u141 "waiting colour" (no `[data-waits]`), visible u141 "Type a number" (line said Reading correct),
  hidden u141 "mixed counts". Earlier: every u144 test and the u140 twin case.
- Not verified: the `qr_read` fixture change against other `aReadPaper` specs (u135, u136, p6, s4, p61, inventory-*).
- Before merging #1017 the coordinator runs (not @core): u140-u144 visible + holdout, u135, u136, u137, u78, u96, u76, u50, u61, s4, p6, u3, u79.
  Known reds on main, not #1017's: u78:282, s4:375, u79:73.

## Traps (don't repeat)
- One screen change = one ticket (LESSONS 2026-12-06). Don't split S22 work again.
- Test DB: build a fresh one per run (`drop database s22_t; create database s22_t; bin/testdb fresh …/s22_t`); nightly_t has leftover
  rows that cause duplicate-key errors. `bin/testdb fresh` needs an empty database.
- A worktree needs its own `apps/web/node_modules` (`npm ci`): Turbopack refuses a symlinked one.
- loop 0.8.4 may drop ticket files with ( ) [ ] in their paths; if finish says "ignored files outside the ticket", stop.
- Never two `loop plan` jobs at once (they share the main checkout).

## After #1017 merges
- `loop-release`: staging, Nimish's go, production; check the Check page live on the G3 Week 44 paper.

## Other lanes (not this job; see `git show 14c3b49f0:HANDOFF.md`)
- Nightly #1004/#1005/#1006; Grades 1-4 curriculum chain (ADRs 0126-0129, Gate 0 PR 965 needs Nimish's go). Next free ADR: 0140.
