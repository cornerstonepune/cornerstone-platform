# Handoff: reason gate 0.92

- `marking.reason_gate` seeded 0.92 (was 0.98), on Nimish's "Yes, use 92%"; ADR 0137 amended twice (the gate, and three buttons on every row, which replaces point 4's "never presses Right or Wrong for a digit answer").
- Test `test_reason_trust.py` pins the new seed and its edge (46 of 50 trusted, 45 of 50 not).
- Not run locally: the engine test (the scratch worktree's venv lost the engine import after `bin/testdb fresh`); CI runs it.
- Live effect expected: only "read as wrong, confident" (47 of its newest 50) becomes trusted; blank and unsure stay with a person.
