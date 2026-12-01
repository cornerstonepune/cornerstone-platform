# Handoff: a stop must not end a reading (ADR 0133)
**State (1 Dec 2026):** tests written (`packages/engine/tests/test_stop_held.py`), linted, NEVER RUN: the database was still
filling. No product code, no stress, no PR, no review. Two sessions have now stopped at the context budget.
**Asked:** direct work, ordinary tests, one independent reviewer. Not the loop tool. Do not merge: ask Nimish (a merge releases).
**Next**
1. Run `uv run pytest -q tests/test_stop_held.py` on today's code; quote each failure in the PR. The last test (every level,
   each copy once) is a guard and is expected to pass today; every other must fail. Fix a test that fails for the wrong reason.
2. `retire.stop`, after the "at least one kind" check and before the first write (a sketch, not run):
   `asked = said["withdraw"]; hold.to_change(conn, asked); busy = hold.in_use(conn, asked)`; then
   `now = _not_given(conn, _items(conn, code, kind, said["levels"]))`. In `now` and not in `asked` -> refuse, naming them
   ("approved while this waited: press Stop again"). In `now` and in `busy` -> refuse, naming them, with `hold.IN_USE`.
   In the loop each level sends back only what is in `now`; the `print_status <> 'void'` guard then has nothing to do.
   Call it as `hold.in_use` (a test replaces it). `_NOT_GIVEN`: `f.flow in ('given', 'printed')` (decision 4).
   Rows are taken BEFORE the second list: ADR 0133 decision 1 as corrected.
3. `workflows.json` handovers: `engine/w1_bank/retire.py` -> `engine/w2_print/hold.py`; root `tests/` layout test (find it: it is
   under `packages/engine/tests` or the root `tests`), `test_paper_held.py`, `test_retire_kind.py`, `test_types.py`, ruff, core suite.
4. Stress (a scratch script, not committed): `_class`, `scans` of `test_paper_held.py`, many rounds, random copy order, the
   stop rolled back; count `DeadlockDetected` on the reader with the old and the new `retire.py`.
5. PR, CI green, independent review, then ask Nimish, naming decision 4 as their question.
**Checked, don't repeat:** `print_opened` already refuses a copy a stop sent back; the reader writes no child, skill or
`skill_level_question_type` row; `kind_stop` is locked nowhere else. `given` does not refuse a copy a stop sent back while it
waited (as today; its own ticket if it matters).
**Database:** `stop_kind` on port 54329, filled by another process; tests need no `bin/testdb`/`bank refill` running and tens of
thousands of `item` rows. Set both DATABASE_URL and TEST_DATABASE_URL. Never restart the container.
