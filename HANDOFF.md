# HANDOFF
**Updated:** 2026-12-07 · **By:** planner (loop 0.9 switch, finish) · **Branch:** plan/loop-0-9-finish
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## State
- loop 0.9.0 installed for all projects; `~/.local/bin/loop` is 0.9.0. Board agent `com.loop.board` rebuilds
  `~/cornerstone/private/board.html` every 5 minutes (`loop board --live`). The board is the queue.
- This branch (ADR 0146): `.loop.json` gains `live_env` and `plan_check`; `engine.core.db.connect` opens read-only in
  SQL when PGOPTIONS asks (the Supabase pooler drops PGOPTIONS). Test `tests/test_live_read_only.py` (core).
- Proven on live through the real pooler: plain connection `off`; `db.connect` `on`, an update refused.

## Tests
- `uv run pytest tests/test_live_read_only.py tests/test_core_budget.py`: 8 passed. Without the db.py change the write
  test fails (1 failed, 3 passed). CI run 1 failed engine-checks: ADR 0146 had no `Goal:` line; fixed in 458c28bcb.

## Next step
1. Merge this plan PR when green, then merge main into `plan/handoff` (PR 1058) and record the state there.
2. Fee account (#1048–#1054) and parent desk start as their own sessions. Seeds made before 0.9 need `loop prove <N>`.
   family-record and fee-account stay BROKEN until their `checks` tickets merge (#1025 = PR 1061, not reviewed).

## Blocked
- None. Not done: a read-only database role for `LIVE_DATABASE_URL` (the lock; this change is a guard).

## Don't repeat
- Do not merge PR 1068 (parent desk, written before Nimish's decisions).
- Re-running loop init changes nothing here: `check_pr.py` already matches 0.9.0; `loop.yml` keeps this repo's Postgres.
