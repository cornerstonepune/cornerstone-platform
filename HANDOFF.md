# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 · **By:** Planner (gate 0, direct, no tickets) · **Model:** claude-opus-5-5
**Lanes:** G1–G4 map gate 0 (this) · M6 K1 pilot · profile mapping G1–G4 (live, #958) · **Branch:** plan/g1-g4-gate0 (local clone, no remote, not pushed)

## G1–G4 gate 0 (structure) — state
- Built and committed locally: migration `20270223090000_g1_g4_gate0_structure.sql`, ADR 0125, `tests/test_g1_g4_guards.py` (7 tests, 4 in core), config `rebuild.bands` (G1–G4) and `rebuild.topics` (EMPTY), view `one_table`, GLOSSARY lines, db/schema.sql and engine/checks/rules.json regenerated from a gate0_ database.
- Proven on local DB gate0_green (fresh + this migration): the 7 new tests pass; they failed on gate0_base (no migration) for missing columns. Migration applies twice.
- NOT on live. Nothing pushed. No curriculum row, pointer or 244→72 map loaded. teaching_card / behaviour not created.
- Guards act only for (band, topic) in `rebuild.topics` with band in `rebuild.bands`; K1/K2 never. The skill-retirement guard is always on (no skill could retire before).
- Open, for Nimish: how a split skill (21 old skills, more than one new home) is held — ADR 0125 options (a) successor table, (b) mark follows its objective. Until decided, a split skill with evidence cannot retire.
- Open: a mark written onto a skill retired by reason alone is not refused (would need an evidence_event guard).
- Next: Nimish's call on the split; then a coordinator pushes this branch as a PR; then gate 1 (examples).

## K1 pilot — state (from 26 Nov, unchanged here)
- Live: K1-A 21 children; 17 of 45 teaching slots have a rubric. Unproven: 0 K1 marks, 0 evidence on live.
- Next: save one real mark, trace to evidence_event and the child page; merge #949; `loop clean 955`.

## Profile mapping — state (from main, #958)
- LIVE: 399 objective→skill links, 244 skill groups. 25 objectives have no fitting skill. Close #954/#956.

## Don't repeat / blocked
- ENGINE_CORE_MAX raised 231 → 235 for the 4 new core tests (the core was full).
- `engine live rules --write` defaults to LIVE: always pass `--url` to a local gate0_/test database.
- An ADR Goal line naming a PROJECT.md goal must read `Goal: none — proved by …`. Separate test DB per job.
- `nightly` on main failed 25 and 26 Nov. Never print child names; passwords/keys typed by Nimish only.
