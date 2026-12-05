# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/s22-redraw-tickets (from main eb19d0ca8)

## S22 Check redraw: ticketing started, stopped at the context budget (no issues or seeds made yet)
- Done: ADR 0138 marked accepted and given a "Build decisions" section (the five-ticket split A/B/C/E/D, files, order,
  section 1 wording, reason line under Result, `data-says-focus` removed). Read it before ticketing.
- **Blocked:** Nimish's S22 approval (design/approved.json: S22-check-answers date 2026-12-05, hash b7456157274f2f10) is unsaved in
  the main checkout and the guard hook refuses any commit of design/approved.json by the planner ("only `loop approve` run by him").
  It is NOT on this branch. Coordinator: ask Nimish to re-run `loop approve S22-check-answers`, or commit it through the path the hook
  allows. Never revert it.
- Next (fresh planner session): make the five issues and seeds `plan/t<N>` per ADR 0138's build decisions. Old specs each seed must
  update: u135 (data-take, standing, says-focus, nothing-waits fold), u136 (data-take, standing "Paper 2 of 3 back"), u137:112 (data-how),
  u76:116 (region "This scan" → "Paper details"), u78:285-295 and s4:281-286 (child walk wording), s4:193/240/307 and u79:103-109
  (says-focus → row `[data-says]`), u3:159 (data-take), p6:124 (standing), u96:89 (leads, moves in D). E changes the nothing-waits
  fold: re-check u135:274 and u136:178 (Hari, "Show them").
- Proving red: the Check specs need the Postgres container `cornerstone-loop-pg` (not running now) + a production build; write all
  five new specs on one scratch branch off main and run them once (`bin/testdb fresh …`, then `pnpm exec playwright test <specs>`).
- Every ticket must carry the Shell note (one simple command per Bash call; no pipes, heredocs, `$(…)`, never `cd` + git in one call;
  single-line commit message), say Blocked must read exactly `None`, and list file paths in backticks one per bullet. Builders' shell
  also refuses `(` `)` `[` `]`: they edit bracketed paths with the Edit tool only (see #999).

## Tests
- None run this session (no code or tests changed; nothing to prove yet).

## Don't repeat
- Don't try to commit design/approved.json from a planner session: the guard blocks it.
- The S22 wireframe is ~71k tokens; extract its text with a script (strip style/svg/tags) instead of reading it.
