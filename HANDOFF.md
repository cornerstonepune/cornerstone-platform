# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (~09:50 IST) · **By:** Plan (gate 0, direct, no tickets) · **Model:** claude-opus-5-5
**Milestone:** G1–G4 map, gate 0 (structure) · **Branch:** plan/g1-g4-gate0 (local clone, no remote) · **PR:** none (not pushed)

## State
- Tests (on local DB gate0_green): core 233 passed 2 skipped; holdout 34 passed; typecheck 3 passed; lint clean; new + rule tests 122 passed 1 skipped. Commands from .loop.json, TEST_DATABASE_URL=…/gate0_green.
- Last thing done: commit b0f3ab03e. Migration 20270223090000, ADR 0125, test_g1_g4_guards.py (7, 4 in core), config rebuild.bands / rebuild.topics (EMPTY), view one_table. The new tests were red on gate0_base (no migration).
- Not on live. No curriculum row or 244→72 pointer loaded. teaching_card / behaviour not created.
- Other lanes unchanged since 26 Nov: K1 pilot (0 K1 marks on live yet), profile mapping (#958 live).

## Next step
Nimish decides how a split skill is held (ADR 0125, "A split": (a) successor table or (b) mark follows its objective); then a coordinator pushes plan/g1-g4-gate0 and opens the PR.

## Blocked / open questions
- Split skills (21 old skills with more than one new home): open. Until decided, a split skill with evidence cannot retire.
- A mark written onto a skill retired by a reason alone is not refused (would need an evidence_event guard).

## Don't repeat
- `engine live rules --write` defaults to LIVE: always pass `--url` to a local gate0_ database.
- The core was full (231): ENGINE_CORE_MAX raised to 235 for the 4 new core tests.
- An ADR Goal line naming a PROJECT.md goal must read `Goal: none — proved by …`. Separate test DB per job.

## Files touched this session
- supabase/migrations/20270223090000_g1_g4_gate0_structure.sql — columns, guards, one_table
- docs/adr/0125-…md, GLOSSARY.md — the decision and its words
- supabase/seed/config.json — rebuild.bands, rebuild.topics
- packages/engine/tests/test_g1_g4_guards.py, tests/core.txt, tests/test_core_budget.py — tests and core
- db/schema.sql, packages/engine/engine/checks/rules.json — regenerated from gate0_green
