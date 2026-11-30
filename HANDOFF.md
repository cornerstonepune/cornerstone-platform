# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 · **By:** Plan (gate 0 second pass, direct, no tickets) · **Model:** claude-opus-5-5
**Milestone:** G1–G4 map, gate 0 (structure) · **Branch:** plan/g1-g4-gate0 (local clone, no remote) · **PR:** none (not pushed)

## State
- Second pass closed the review's holes in the same migration 20270223090000 (400 lines): a person counts only via app_web/app_engine login; a proposal vouches for the one row it names (kind, row, maker ≠ checker or a person's yes, newest decision, written_as a service role); the four links guarded; switch-on refused while unclean, switch-off only by a person; subject must be the topic's; deferred no-home check; scoreboard E3 (marks on a pointerless retired skill, kept) and V1 (bypass count).
- Tests: test_g1_g4_guards.py (7) + test_g1_g4_vouching.py (7), 8 in core (ENGINE_CORE_MAX 239). Red on the first pass (gate0_green); each of 11 triggers disabled in a rolled-back transaction turns its test red.
- Fresh gate0_final2 (port 54339, migration run twice): core 237 passed 2 skipped; holdout 34; types 3; lint clean; gate-0 + rules + privileges + layout 30 passed. probe.py: all ok except the control "row with a passed proposal" (refused on purpose: names no row, written by owner; ADR 0125 Assumptions).
- rebuild.topics is now seed_once (a reload would have switched topics off).

## Next step
Nimish: split skills (ADR 0125 "A split"). Coordinator: push plan/g1-g4-gate0 and open the PR. Before the first topic is switched on, live must connect as app_web/app_engine (ADR 0046), and map_ledger's apply must set learning_objective.proposal_id (builder ticket).

## Blocked / open questions
- Anyone with the app_engine/app_web password is a "door"; the database cannot tell the engine from a script using it.
- A topic's own subject_code change is not guarded on a topic already on.

## Don't repeat
- Set DATABASE_URL and TEST_DATABASE_URL inline in EVERY command: conftest falls back to port 54329 when unset (it happened once this session; tests rolled back; the session fixture may have committed one school-year row there).
- A proof plugin must touch only the test's own `conn` (pytest_runtest_call), never db.connect: conftest commits on its own connection.
- schema.sql: container pg_dump 17.12, `--schema-only --no-owner --no-privileges -n public -n pii`. `engine live rules --write --url <local>`.

## Files touched this session
- supabase/migrations/20270223090000_g1_g4_gate0_structure.sql, supabase/seed/config.json
- packages/engine/tests/test_g1_g4_guards.py (setup made legitimate), test_g1_g4_vouching.py (new), core.txt, test_core_budget.py
- docs/adr/0125-…md, GLOSSARY.md, docs/loop/notes/g1-g4-scoreboard.sql, db/schema.sql, engine/checks/rules.json
