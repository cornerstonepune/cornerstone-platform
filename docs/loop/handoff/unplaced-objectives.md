# Handoff: the 10 real maths objectives with no unit

**What:** 8 G2 objectives split from a source objective (LO-G2-N020…N027) and 2 G3 ones written for an activity
(LO-G3-N022, N023) carried the heading "see source LO" / "see linked activity", which config `curriculum.units.not_units`
leaves unplaced. Their seed rows (`supabase/seed/curriculum/lo_rewrites/G2.json`, `G3.json`, `new_los`) now name the unit:
`same unit as <source LO>` (the existing `refer_pattern`), or the activity's own heading for G3-N022.

**Live after merge:** the deploy's `engine load --settings` applies the seed (machine rows only), then `units_dry` →
`units_apply` → `curriculum_sign_g2`/`g3`. They join the end of their unit (unit_ord last+1), not right after the source.

**Asked by:** the lessons thread, 11 Dec 06:01 UTC (table: /mnt/project-files/lessons/unplaced-objectives-2026-12-11.md).
The 53 school events/projects stay unplaced by design.

**Unverified:** that the deploy's seed apply updates these 10 rows (it skips rows a person has edited).
