# 0146 — loop 0.9 is adopted, and its live checks open read-only in SQL

Date: 2026-12-07. Status: decided by the planner on Nimish's 7 Dec ask ("a computed board of every slice; harness rules
enforced in code; both before any more slice work").
Goal: none — this changes the harness and guards live; no sentence of the scoreboard is its.

## Context
loop 0.9.0 (nimishshah1989/loop PR 13) adds `loop board`: every slice, its stages and sentences, computed by running
each `scoreboard.json` check against live. It reads two settings from `.loop.json` on main: `live_env` (the file outside
the repository that holds `LIVE_DATABASE_URL`) and `plan_check` (the command a plan branch must pass). Until they are on
main the board says "No live_env in .loop.json on main" and every check runs without the live address.

loop asks live for read-only with `PGOPTIONS=-c default_transaction_read_only=on`. Supabase's session pooler drops
startup options: tested 7 Dec, `show transaction_read_only` = off. So a live check could write.

## Decided
1. **loop 0.9 is this repository's harness.** `.loop.json` gains `plan_check: bin/check` and
   `live_env: ~/cornerstone/private/live.env`. The env file stays on Nimish's Mac, never in git.
2. **Read-only is said in SQL, in the engine's one connection door.** `engine.core.db.connect` runs
   `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY` (and commits it) whenever PGOPTIONS asks for
   `default_transaction_read_only=on`. Every `bin/engine … check … --live` the scoreboard and board run goes through it.
   Nothing changes for a connection opened without that ask. Test: `packages/engine/tests/holdout/test_live_read_only.py`
   (run on every pull request with the hidden tests: the engine core is at its budget of 260), which plays the pooler with an empty `options` in the address. Proven on live 7 Dec through the real pooler:
   a plain connection reads `off`; `db.connect` reads `on` and an `update` is refused with `ReadOnlySqlTransaction`.
3. **Slice labels on GitHub**: `slice:family-record`, `slice:fee-account`, `slice:parent-desk`; `checks` marks the
   tickets that make a slice's checks run. While a slice's checks are BROKEN only its `checks` tickets may build.
4. **Seeds made before 0.9 are unproven**: `loop build` refuses each until `loop prove <N>` passes.

## Not covered
- A check that is not Python through `db.connect` (a `psql` line, say) gets no SQL read-only. None exists today.
- This is a guard, not a lock: a statement can still say `SET TRANSACTION READ WRITE`. The lock is a read-only
  database role for `LIVE_DATABASE_URL`; not made.
- `bin/engine … --live` run by hand without PGOPTIONS is not read-only.
