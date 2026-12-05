# HANDOFF
**Updated:** 2026-12-05 (night) · **By:** coordinator (Opus 5.5) · **Branch:** plan/handoff-1205
_Overwritten at the end of every session. Keep under 30 lines. Facts only._
## 5 Dec (night): S22 CHECK SCREEN REDRAW APPROVED, BUILD IT FIRST
- Nimish ran the approve command for S22-check-answers (redraw of PR 1002, ADR 0138: four labelled sections, details on top, one-line photo tools, summary on the table, no Why column). It sits UNCOMMITTED in the main checkout's design file; the next `loop plan` commits it. Nobody discard it.
- NEXT, before the nightly work below: `loop plan "Ticket and seed the S22 Check screen redraw (R1-R5, ADR 0138)"`, build, review, merge, release, check it live on the G3 Week 44 paper. This is the screen Nimish is waiting to see.

## 5 Dec (night): NIGHTLY SUITE RED, being fixed (Rule 14: fix before new work)
- Nothing buildable without Nimish (no ready tickets; every open item waits on him), so this session took the nightly red, red every night since 18 Nov (issues 885…1000).
- Run 47469315011 (5 Dec): engine 9 failed (test_gates u107-my-day.spec.ts:250 skips itself; test_capture_routes lambda 'once' kwarg; test_python_pin loop.yml no UV_PYTHON; test_states_and_subject fortnight-grid.tsx:18 'Music'; test_table_budget 88 tables/121 functions; test_guide 'Yes, the child wrote' gone since PR 998; test_asks x2; test_people D026 roles); proofs 1 ('6 new tables have a named owner and no staff name lands outside pii'); browser ~50 failed over 5 shards (timetable build u110-u113, assessments u73/u87/s42, curriculum u17/u42/u104/m1-13, paper u131/u137/u61, m4-the-maker, u12, u49, u53, u64, u76, u77, u93, s1, s3, s4, screens.spec.ts:125).
- STARTED: `loop plan` job for the ENGINE + PROOFS failures only (stale test vs product bug each; stale ones fixed on a plan branch with PR; bugs become tickets; browser specs not touched). Output: scratchpad of session 11b6c14f, plan-nightly-engine.out. NEXT: read its result (`gh pr list`, new issues), build/merge per the loop; THEN a second `loop plan` job for the browser failures (list above; same rule).
- PLANNER DONE, MERGED: PR 1007 (83bd41ae4, ADR 0139): stale tests updated (ADR 0137/0115), loop.yml pins Python 3.12, table budget 88 with raised_by, owners for expense/stock_move/skill_profile_group in workflows.json; 53 passed locally, proofs pass=4 fail=0; full nightly NOT re-run (tonight's run is the check). Tickets: #1004 fortnight-grid 'Music' from the subject row (seed plan/t1004), #1005 size:small guide quotes old Check buttons (seed plan/t1005), #1006 u107-my-day.spec.ts:250 skips itself (needs a plan job). NEXT: `loop run-ticket 1004`, `loop run-ticket 1005`; plan job for #1006; then the browser job.
- Stop hook flagged tests/test_types.py (9 pyright errors, e.g. paper_edit.py:10 edit_others unknown); re-run directly on main: 3 passed. Cause unproven (stale pyright cache?). If it recurs, look before trusting it.
- Old remote branch plan/handoff conflicts with main (metrics.jsonl) and has no PR: left alone; this note is on plan/handoff-1205.


**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/s22-check-wireframe (from main 381471244; committed, NOT pushed)
**Note:** the coordinator's fuller handoff is on the local branch plan/science-resources (unpushed); main's earlier HANDOFF was from 26 Nov.

## S22 Check page redrawn (ADR 0138, proposed)
- design/wireframes/S22-check-answers.html: states C1–C7 replaced by R1–R5. Edit-before-print states 1–18 unchanged.
  R1 = a made-up G3 2026-W44 paper, Roll 14, sheet CS518B73, scanned 31 Oct 11:47 (live questions and mix: 23 answers, 12 right, 3 wrong, 8 blank), laptop.
  R2 = same paper before sign-off (16 wait, with the reader's reasons). R3/R4 = phone. R5 = every other action placed.
- Questions and mix from the live paper; roll, sheet code, scan time and every reading made up (repository is public). Educator shown as ‹Educator›.
- Rendered and looked at (Playwright, 1340 wide, laptop and phone frames). Tokens only; no raw hex, rgb or px.
- Approval: S22 is STALE now; the approval is Nimish's own, in his terminal.

## Blocked / waits for Nimish
- NOT PUSHED yet. Real roll, sheet code, scan time and readings were swapped for made-up ones (grep-checked); safe to push for his approval.
- Unverified: "1 of 5 back", "7 of 7 for this child" and "previous paper (6 of 7)" are copied from his screenshot words, not queried.
- After approval: one build ticket for the layout (no engine change).
