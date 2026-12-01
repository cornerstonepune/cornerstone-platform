# Assessments board: a paper's questions read once (ADR 0134)
**State:** built on `plan/board-queries`, 1 Dec 2026. No rule, screen or row changes: one function replaced, two lists' SQL rewritten.
**Why:** Nimish, 1 Dec 2026: "Yes, fix the board" (pages that could not load, and slow).
**Measured on live, read only:** `staff_sees_sheet` over every paper for an educator with subjects 3,119,212 pages; the new
`sheet_subject` body over the same papers 19,677. The papers list's own query (`papersCte`) 131,683 before, 60,526 after.
Same answers: 737 of 737 worksheets' subjects, 407 of 407 papers' topics, skills and subject.
**Next:** review, checks, merge; then compare live pages and the marks snapshot (nothing here touches marks).
**Not done:** Check answers and To do still ask `staff_sees_sheet` of every answer, not of every paper.
**Blocked:** none.
