# The skills a paper is drawn from, read from an index (ADR 0136)
**State:** built on `plan/maker-skills`, 1 Dec 2026. One index, one query in `w2_print/shelf.py`; no rule, screen, row or mark changes.
**Why:** Nimish, 1 Dec 2026: "Yes, fix them". Making an assessment listed the skills it may draw on: 72,719 pages, 10.4 s on live.
**Proof:** `tests/test_drawable_skills_index.py`, 9 tests; live 0 of 155 skills different, read only.
**Review:** PASS (equivalence fuzzed, 0 of 541 rounds different); its corrections to the ADR and three tests are in.
**Next:** checks, merge; then read the list's pages on live and compare the marks snapshot (nothing here touches marks).
**Blocked:** none.
