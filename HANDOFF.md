# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/nightly-green (from main eca0c9ba6)
**Note:** the coordinator's fuller handoff is on the local branch plan/science-resources (unpushed).

## Nightly engine shards + proofs (run 47469315011) — ADR 0139
- All 9 engine failures and proof CP-1 #6 reproduced on main eca0c9ba6 against `bin/testdb fresh` (db `nightly_t` in cornerstone-loop-pg).
- Fixed on this branch (stale tests / config, each traced to a deliberate change): capture stub takes `once` (ADR 0137);
  loop.yml pins `UV_PYTHON` at the top; asks/people tests and the `people.decides` description follow ADR 0115's
  `skill_groups` → `profile_approver`; table budget 88 with a CP-54/ADR 0115 raised_by line; workflows.json names owners
  of expense, stock_move (core) and skill_profile_group (N1).
- Proved locally: those 6 test files + test_layout + test_settings 53 passed; `specs/CP-1/checks.sh` pass=4 fail=0 box=2.
- Tickets left: #1004 fortnight-grid names Music (Sonnet, seed plan/t1004), #1005 guide Check steps (size:small, seed
  plan/t1005), #1006 delete u107's self-skipping pictures test (plan job, not a builder).
- Unverified: the full nightly suite (only the listed failures were rerun); the browser shards were out of scope.

## Next
- Coordinator: `loop run-ticket 1004`, `loop run-ticket 1005`; a plan job for #1006. Nightly is green only after all three.
- #1004 touches S2/S6/S7 (approved). #1005 describes S22 as live now; ADR 0138's rebuild must update the guide again.

## Grades 1–4 curriculum chain — plan (1 Dec)
- READ FIRST docs/loop/notes/curriculum-system-one-page.md, ADRs 0126–0129, docs/loop/specs/g1g4-chain-g1-maths.md. Nimish, 30 Nov: "Yes, start building". Tickets are files docs/loop/tickets/g1g4-1..7.md; seeds 1–2 exist, 3–5 need planning; #966 is the first slice. Before a Grade 1 run: topics for money, shape, time, measure; NCERT list by path; `--estimate`. Ticket 7 needs the editor list. No session sorts curriculum by hand.
- Gate 0 (ADR 0125) is PR 965: it changes the database, merges only on Nimish's go. Tests need DATABASE_URL and TEST_DATABASE_URL; never restart port 54329. Next free ADR: 0140.
