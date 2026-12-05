# The curriculum page's part counts, read the fast way every time
**State:** built on `plan/curriculum-gap`, 2 Dec 2026. One query (`apps/web/lib/curriculum-screens.ts` `gap`); no rule, screen or row changes.
**Why:** Nimish, 2 Dec 2026: "Yes, fix them". `gap` ran 73 times on live: mean 3.7 s, min 0.05 s, max 21.9 s; one run read 7 s matching 20,139,255 pairs.
**Cause:** the view `activity_part_source` is guessed at 5 rows (it has 2,577), so Postgres sometimes joins it on the school alone and filters every pair.
**Fix:** the view is read once (`materialized`) and joined on all three columns: live 384 ms, 5,511 pages; the same eight counts (0 different, K2).
**Also:** the curriculum page asked `gap` and threw the answer away (`void fill`); it no longer asks. Setup's overview still does.
**Review:** PASS (0 of 20 comparisons different, as the website role too); the fence does not fix the view's guess of 5 rows: with hash joins off it fell to a nested loop (12 million pairs, under 1 s locally). No test reads `gap`'s own numbers.
**Same risk, not changed:** `curriculum-rows.ts` `activityRows` joins the view the same way (a good plan on live, 325 ms).
**Blocked:** none.
