# HANDOFF
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-26 (~13:25 IST) · **By:** Coordinator (loop:run, side session local_07a3d48e) · **Model:** claude-sonnet-5-5
**Lanes:** M6 K1 pilot (G6.8 live) · profile mapping G1–G4 (live, #958 merged) · **Branch:** plan/handoff (PR #949)

**Also open (1 Dec 2026): a stop must not end a reading.** State: PR 984 (ADR 0135) merged; PR 983 (code): Nimish said merge, on green checks.
Tests: 11 new pass, 8 of the first 9 fail on main; core 231 passed. Reviewed: PASS. Next: merge on green, then check live.
Decided by Nimish: merge, printed copies stay approved (decision 4). Don't repeat: an ADR on a build branch fails loop-guard.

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

## Grades 1–4 curriculum chain — plan (1 Dec)
- READ FIRST docs/loop/notes/curriculum-system-one-page.md, ADRs 0126–0129, docs/loop/specs/g1g4-chain-g1-maths.md. Nimish, 30 Nov: "Yes, start building". Tickets are files docs/loop/tickets/g1g4-1..7.md; seeds 1–2 exist, 3–5 need planning; #966 is the first slice. Before a Grade 1 run: topics for money, shape, time, measure; NCERT list by path; `--estimate`. Ticket 7 needs the editor list. No session sorts curriculum by hand.
- Gate 0 (ADR 0125) is PR 965: it changes the database, merges only on Nimish's go. Tests need DATABASE_URL and TEST_DATABASE_URL; never restart port 54329. Next free ADR: 0136.
