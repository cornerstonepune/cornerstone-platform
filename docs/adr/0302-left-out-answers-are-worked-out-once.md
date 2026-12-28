# ADR 0302: The answers left out of the marks are worked out once for each question asked of the database

Status: accepted (Nimish, 28 Dec 2026, on a decision card: "Include it, merge when green")
Goal: none, proved by packages/engine/tests/test_leave_out.py and the staff-page specs u2, u24 and u165

## Context
- `answer_left_out` lists the answers whose question an educator left out of the marks. The child's page, the papers waiting to be checked, `evidence_placed` and the engine all ask it "is this answer in the list?", answer by answer.
- When the database's counts of its tables are out of date, as after a class's papers are read, it can choose to rebuild the whole list for every answer. On a copy of the test data, with the counts set to zero, one page's query went from 50 ms to more than 60 s. Pages stop at 7 s, so the page showed nothing to check.
- The whole-suite run met this on 28 Dec 2026 (u2, u24). Live has no question left out yet, so it is quick there today; it would slow once educators leave questions out.

## Decision
1. The view builds its list once for a statement and reads it back, and builds each paper's assessment and class once inside that. Both are materialized parts of the view.
2. Same columns, same rows, same rights (`security_invoker`). No page or engine code changes.
3. Fixed in the view, not page by page: about twenty reads use it, and the next one would forget.

## Cost
A read of one answer now builds the list too: about 75 ms on live's data on 28 Dec 2026, all 961 papers. If papers grow tenfold, store the list instead.
