# Handoff — a level for every old paper's question

Date: 2026-12-10. Nimish 04:52 UTC: "roughly tag" the ~1,000 old-paper questions with Easy/Medium/Hard/Advance (5-10% off
is fine). Coordinator 04:56: estimated levels also steer next-step suggestions (thread's recommended option), behind a switch.

Done
- `engine/w3_read/legacy_levels.py`: straight sum → the bank's numbers rule (`placing.place`); word problem / missing
  number → the level the bank's questions of that kind most often have in the same skill and number size; explanation →
  Advance; other bare (place value) → Medium. Marked `tags.level_by='estimate'` + `level_rule`.
- `engine curriculum legacy-levels [--apply|--revert]`. Live runs `legacy_levels_dry` / `legacy_levels_apply` need the curriculum-run choice list (a protected workflow file, plan branch only): not in this PR.
- `legacy.load_paper` levels a new old paper's questions only when config `legacy.estimate_levels` is true (absent = off),
  so test_legacy's "a paper from before the levels names no level" still holds for files loaded without the switch.

Accuracy (local bank, learnt from half, scored on the other half): sums 3110/3898 (80%), word problems 889/1043 (85%),
missing numbers 640/714 (90%). The live dry run prints the live bank's figures.

Effect: once applied, old answers feed the map by level and `next_difficulty` (e.g. repeated no-carry mistakes → Easy
aimed at M_NOCARRY). Switch back: run `engine curriculum legacy-levels --revert`.
