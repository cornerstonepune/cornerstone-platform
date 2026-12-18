# 0258 — An index for the papers' questions: item (id) include (skill_set_code, difficulty)

Date: 2026-12-18. Status: accepted (Nimish, 18 Dec 2026 11:14 IST: "ok, go ahead and do the needful", answering the stability report).
Goal: none — a speed change; proved by live timings of /children/assessments before and after (stability thread).

## Why
- Every list of papers (`lib/papers-cte.ts`, the Assessments list and the Across page) reads each paper's questions by id for their skill set and level.
- That is ~6,200 id lookups into `item` (140 MB live). It is larger than the Micro database keeps in memory, so cold lookups read the disk.
- Measured on live, 17 Dec 2026: this part took 1.2 s cold and 0.56 s warm. The whole list statement took 1.3–3 s (`slow query` log lines on Vercel).

## Decision
- Add `item_papers_idx on item (id) include (skill_set_code, difficulty)`.
- Each lookup then reads this small index only, never the wide table rows.

## Not chosen
- Upgrade the compute: Nimish said no (10 Dec).
- Cache the list: it changes on every approve, print or scan, and is per person.
