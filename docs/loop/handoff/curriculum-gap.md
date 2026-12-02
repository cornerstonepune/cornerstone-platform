# The curriculum page's part counts, read the fast way every time
**State:** built on `plan/curriculum-gap`, 2 Dec 2026. One query (`apps/web/lib/curriculum-screens.ts` `gap`); no rule, screen or row changes.
**Why:** Nimish, 2 Dec 2026: "Yes, fix them". `gap` ran 73 times on live: mean 3.7 s, min 0.05 s, max 21.9 s; one run read 7 s matching 20,139,255 pairs.
**Cause:** the view `activity_part_source` is guessed at 5 rows (it has 2,577), so Postgres sometimes joins it on the school alone and filters every pair.
**Fix:** the view is read once (`materialized`) and joined on all three columns: live 384 ms, 5,511 pages; the same eight counts (0 different, K2).
**Test:** `tests/m1-13-curriculum-fill.spec.ts` already holds the four counts to every part of every activity.
**Blocked:** none.
