# Handoff — the 36 gap objectives were retired on live

Date: 2026-12-10.
Cause: `new_lo_ledger.orphans` treats every machine N-code outside the seed ledger with no activity as an orphan, and
apply-seed's `_retire_orphans` retires it. `stmt-gaps` objectives are never in the ledger, so the next `curriculum_apply`
retired all 36 (run c9308a20). Codes also skipped numbers: `stmt_gaps.fill` added a "taken" count on top of a database
max that already counted each insert.
Fix: an objective that holds a framework code (objective_statement) is never an orphan; `fill` asks for max+1 each time.
Test: tests/test_gap_objectives_stay.py. tests/test_apply_seed.py has 4 failures on a local DB both before and after
this change (local data), not from it.
Next on live (queue is the lessons thread's until it says done): `stmt_gaps_dry`, `stmt_gaps` (makes fresh live gap
objectives; the old 36 stay retired), then `lo_write_g1..g4`, `units_apply`, sign.
