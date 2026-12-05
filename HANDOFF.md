# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/s22-redraw-tickets (from main eb19d0ca8)

## S22 Check redraw: ticket design done, no issues or seeds made yet (stopped at the context budget again)
- Done: ADR 0138 now has a "Ticket design" section: chain A → B → C, E → D, every new spec's name and selectors, column widths, and the
  exact old-spec lines each seed must update. Next planner: read only that section plus the files it names; do not re-derive the design.
- Next: for each of A, B, C, E, D in that order: `gh issue create` (sections from `loop-ticket`; file paths in backticks, one per bullet;
  the Shell note; "Blocked must read exactly None"; Budget; Screens: S22-check-answers), branch `plan/t<N>` from main, commit visible
  spec + hidden spec (`apps/web/tests/holdout/`) + old-spec edits, prove red, push. A can be proved red now; B to D build on earlier
  tickets' code, so prove each red once its predecessor is merged (or against main, naming which assertions are red by design).
- Proving red: Postgres container `cornerstone-loop-pg` + `bin/testdb fresh postgresql://postgres:postgres@127.0.0.1:54329/postgres`,
  a production build, then `pnpm exec playwright test <spec>` in apps/web.
- **Blocked:** Nimish's S22 approval (design/approved.json, hash b7456157274f2f10) is still unsaved in the main checkout; the planner
  may not commit it. Coordinator: have Nimish approve S22-check-answers again himself. Never revert it.
- Builders' shell refuses `(` `)` `[` `]`: they edit bracketed paths with the Edit tool only (see #999).

## Tests
- None run this session (only ADR and handoff text changed; design committed in 45dd0a341).

## Don't repeat
- Don't commit design/approved.json from a planner session: the guard blocks it.
- The S22 wireframe is ~71k tokens; its R1–R5 facts are in ADR 0138's Ticket design. Don't re-extract it.
- Don't read the Check page files whole again: the Ticket design names the lines that matter.
