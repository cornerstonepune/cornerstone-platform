# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-01 · **By:** Planner (loop plan, timetable bands) · **Model:** claude-opus-5-5
**Lanes:** browser core red (#968 seeded) · M6 K1 pilot (G6.8 live) · profile mapping G1–G4 (live) · **Branch:** plan/t968

## Browser core red since 30 Nov — #968 (state)
- Cause: /timetable opens on today's week, now a K2 week with bands; a band is a Card with `padding: 0`, 34 px tall → u90 cardInsides + cardGaps (58 px) fail at 1440 and 400. No code change caused it.
- Seed `plan/t968` pushed: visible `apps/web/tests/u968-band-is-a-card.spec.ts` (date-free, Mon 23 Nov 2026; red 4/4), hidden `packages/engine/tests/holdout/test_t968_band_card_hidden.py` (red 2/6). Fix proved green on a throwaway copy; details in `docs/loop/handoff/968.md`.
- Next: `loop run-ticket 968` (size:small). Not @core: browser core is at 120/120.
- Don't repeat: a 40 px band (lessons 64 px apart) is impossible with 12 px padding; ~46 px is the fix. Locally u90 `/children` and m1-09 "her menu marks" fail on untouched main too (unverified why; CI does not report them).

## K1 pilot — state (verified 13:06 IST)
- Live: K1-A 21 children, educator account, 99 slots (23 Nov-4 Dec). **17 of 45 teaching slots have a rubric** (rest: 14 Sports Day practice, 10 past 23-25 Nov, 4 with no activity attached). Voice key set. #952 and #957 released; Smelling Bottles rubric seen on the live site.
- Unproven: 0 K1 marks, 0 evidence; no mark on live has produced evidence_event; child summaries last computed 18 Nov; no website voice note tried; educator sign-in unchecked.
- Next: (1) save one real mark; trace it to evidence_event and the child page. (2) Tick PROJECT.md G6.5-G6.8 as live proves; merge #949; `loop clean 955`; remove worktree scratchpad/g68.
- Nimish to OK model-drafted level words of F001-F006. Tickets: educator picks activity on S3; later fortnights' load; voice confirm default; 30 s cap; silent voice failure; add test_k1_offer_only.py to tests/core.txt; `tt_edit.py:120` checks the old subject; #948 notes.

## Profile mapping — state (from main, #958)
- LIVE: 399 objective→skill links (G1–G4), 244 skill groups, approver Nimish; migration 20270222090000. View check: kind 130 (was 0); 1,666 of 1,667 objectives reach a word. Model-drafted, 67 groups unsure, no educator review.
- 25 objectives have no fitting skill (new skills or Nimish's call). K1/K2 out of scope. PRs #954/#956 superseded: close them.
- Nimish asked that this work run directly, without loop tickets/planner/builder sessions.

## Don't repeat / blocked
- One owner per PR. Long sessions stall on the context budget. `loop build` splits --allowedTools; a builder under a scratchpad worktree gets no shell: let `loop finish` run the checks.
- An ADR Goal line naming a PROJECT.md goal must read `Goal: none — proved by …`.
- Main checkout may be on another session's branch: use a worktree, never switch it. Separate test DB per job.
- `nightly` on main failed 25 and 26 Nov. Never print child names; passwords/keys typed by Nimish only.
