# 0139: The nightly failures of 5 December — which side was wrong

Date: 2026-12-05. Status: accepted (Plan, unattended; same method as ADR 0106).
Goal: none — this records verdicts; the nightly run (engine shards + proofs) is the check.

## Context
Nightly run 47469315011 failed in the engine shards (9 tests) and the proofs job (CP-1 proof 6). Every one still failed
on main eca0c9ba6, run against a fresh `bin/testdb fresh` database. Each was judged "code broke a rule" or "a deliberate,
recorded change made the test's expectation out of date". Only the second kind changes a test or a config file.

## Decision
| Failure | Verdict | Fix |
|---|---|---|
| `test_capture_routes` — stub lacks `once` | test stale | #992 (ADR 0137) gave `marking.correct` a `once=False` argument on purpose; the stub takes it |
| `test_python_pin` — `loop.yml` has no top-level `UV_PYTHON` | config wrong | `loop.yml` gains `env: UV_PYTHON: "3.12"` at the top (it was only on one job) |
| `test_asks` ×2 — `skill_groups` waits on `profile_approver` | test stale | ADR 0115 made that kind and that role on purpose; `WAITING` gains `skill_groups`, the config row's description names the role and that the coordinator's "any decision" does not reach it; the role-word regex accepts `_` |
| `test_people` — a thirteenth role | test stale | ADR 0115's `profile_approver` (campus scope, granted by a founder only) joins the expected roles; every other role is still granted by head or coordinator |
| `test_table_budget` — 88 tables, budget 87 | budget line missing | ADR 0115 shipped `skill_profile_group` without a `raised_by` line (the budget test is nightly only, so no PR caught it). Budget 88, with the reason it is a table |
| proofs CP-1 #6 — three tables with no owner | map incomplete | `workflows.json` names them: `expense` and `stock_move` in `core` (where `money_claims.py` and `stock.py` live), `skill_profile_group` in N1. Not the data register: it lists what the school holds about a child, and these hold nothing about one |
| `test_states_and_subject` — `fortnight-grid.tsx` names `Music` | code wrong | #1004 (ADR 0106 already ruled it; no ticket was ever opened) |
| `test_guide` — check-page buttons the page no longer has | code (copy) wrong | #1005 (size:small): the guide follows the live S22 page |
| `test_gates` — `u107-my-day.spec.ts:250` skips itself | spec wrong | #1006, a plan job (a builder may not edit a test; this job did not touch browser specs) |

## Rejected
- Exempting `fortnight-grid.tsx` (ADR 0106's reason stands: its map puts subject words on screen).
- Putting the three tables in the data register to satisfy the proof: the register is the parent-facing list of child data.
- Recording `skill_profile_group` as possible columns on `registry_skill`: the seed loader owns those rows and their
  `source`/`authored_by`; a person's approval carries its own provenance and is reverted by deleting its row.

## Consequence
The table budget test runs only at night, so a schema PR can ship over budget. Not changed here; worth a core marker if it recurs.
