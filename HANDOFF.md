# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 · **By:** Plan (gate 0 third pass, direct, no tickets) · **Model:** claude-opus-5-5
**Milestone:** G1–G4 map, gate 0 (structure) · **Branch:** plan/g1-g4-gate0 (local clone, no remote) · **Commit:** 681124ae0 · **PR:** none (not pushed)

## State
- Third pass: the guards in migration 20270223090000 now protect ADRs 0126-0128 (ADR 0125 amended). An objective's home is its topic (of its subject); it ends every transaction with a competency line (NCF competency, or 'none' with a reason) and a named source (school line `source_text`, a published outcome link, or new column `no_source`); also_bands count (moving the band into also_bands escapes nothing); `lo_statement` proposals vouch for framework lines; `one_table` is the sheet's row; scoreboard H2/H3 read topics, H10 dropped. Home-skill count rules and their 3 triggers deleted; 2 deferred "whole" triggers added (10 gate-0 triggers).
- Proof on fresh `gate0_third` (port 54339, `bin/testdb fresh`, then the migration run a second time: "second apply ok"):
  gate-0 tests "15 passed"; core "237 passed, 2 skipped"; holdout "34 passed"; types "3 passed"; lint "All checks passed! / 840 files already formatted"; rules/privileges/layout + gate-0 "89 passed".
- Each trigger disabled inside the test's rolled-back transaction turns tests red: learning_objective_guard 9 failed; learning_objective_is_whole 1; objective_statement_leaves_whole 1; learning_objective_skill_link_guard 1; activity_objective_link_guard 1; objective_statement_link_guard 3; skill_lo_link_guard 1; registry_skill_retire_guard 1; curriculum_proposal_written_as 6; config_rebuild_switch_guard 1. 0 triggers left disabled.
- New test (nightly, not core): a person's edit to wording, topic and competency through the engine's door is accepted and recorded (educator_seen_by, change_log); the same edit from the owner's connection is refused. Core count unchanged (renamed entry in core.txt).

## Next step
Coordinator: review, push plan/g1-g4-gate0 and open the PR. Before the first topic is switched on: live connects as app_web/app_engine (ADR 0046); map_ledger's apply sets learning_objective.proposal_id (builder ticket); the place station writes `lo_statement` proposals.

## Blocked / open questions
- The job named "H13"; no H13 exists. H10 ("same words in two grades") is the one ADR 0127 makes intended, so H10 was dropped (ADR 0125 Assumptions).
- Unverified: `one_table.marks` with a real mark (proved only at 0); the 17 outside attack probes (probe.py) were not rerun this pass.
- topic_code changes are not in change_log (existing trigger); only educator_seen_by records the person.
- Unchanged from pass 2: anyone with the app_engine/app_web password is a door; a topic's own subject_code change is unguarded.

## Don't repeat
- Set DATABASE_URL and TEST_DATABASE_URL inline in EVERY command: conftest falls back to port 54329 when unset.
- Red-proof plugin: disable the trigger on `item.funcargs["conn"]` in pytest_runtest_call only (scratchpad gate0_off.py).
- schema.sql: container pg_dump 17.12, `--schema-only --no-owner --no-privileges -n public -n pii`. `engine live rules --write --url <local>`.

## Files touched this session
migration 20270223090000, tests test_g1_g4_guards.py + test_g1_g4_vouching.py + core.txt, docs/adr/0125, GLOSSARY.md, docs/loop/notes/g1-g4-scoreboard.sql, db/schema.sql, engine/checks/rules.json, supabase/seed/config.json
