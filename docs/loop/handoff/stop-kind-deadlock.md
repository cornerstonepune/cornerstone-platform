# Handoff: a stop must not end a reading (ADR 0135)
**State (1 Dec 2026):** built and tested; PR open from `claude/festive-stonebraker-a0de61`. Nimish said merge on green checks; it releases the engine.
**Where:** `engine/w1_bank/retire.py` (`stop`, `_NOT_GIVEN`), `workflows.json`, `tests/test_stop_held.py`.
**Decided by Nimish (1 Dec):** ADR 0135 decision 4, a copy printed but not given is not sent back.
**Left, each its own ticket if it matters:** a paper being made or approved at the moment of a stop is not seen by it;
`given` does not refuse a copy a stop sent back while it waited.
