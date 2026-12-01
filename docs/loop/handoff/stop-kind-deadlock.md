# Handoff: a stop must not end a reading (ADR 0133)
**State (1 Dec 2026):** design only. No product code, no tests. The session stopped at the context budget.
**Asked:** direct work, ordinary tests, one independent reviewer. Not the loop tool. Do not merge: ask Nimish (a merge releases).
**Next**
1. Tests in a new file `packages/engine/tests/test_stop_held.py`, using the helpers and `scans` fixture of `test_paper_held.py`
   (do not edit that file; `test_a_stopped_kind_never_brings_back...` there must still pass: the stop still WAITS for an edit).
   Each fails on today's code: reader holds one copy and meets the next during a stop (both ways round): reading ends whole, stop refused
   in words, nothing written (kind not stopped, approvals kept, no history row); stop waiting behind a given keeps that copy's
   approval; a printed copy keeps its approval; a copy approved while the stop waits refuses it.
   A refused stop RETURNS `stopped: False`. Check nothing after `in_use` waits on what a reader holds: stress many rounds.
2. `retire.stop`: ADR 0133 decisions 1 to 4. Keep it small. `retire.py` has no other caller than `api/routes/samples.py`
   (plus tests); `touches` shares `_NOT_GIVEN`, so the page's count follows.
3. `workflows.json` handover; `test_layout.py`, `test_retire_kind.py`, `test_types.py`, ruff, `bin/check`, the `core` suite.
4. PR, CI green, independent review, then ask Nimish, naming decision 4 as their question.
**Database:** `stop_kind` on port 54329 is being filled by `bin/testdb fresh`; if `select count(*) from item` is near 0, drop and fill again.
Set both DATABASE_URL and TEST_DATABASE_URL to it. Never restart the container.
**Don't repeat:** reading all of `test_retire_kind.py`, `edit_paper.py`, goals and the web callers: nothing there changes.
