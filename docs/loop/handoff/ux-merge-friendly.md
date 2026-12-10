# UX batches merge-friendly (10 Dec 2026, interface spec thread)
- Why: every batch PR conflicted on the GOAL.md log line, the batch-state column, HANDOFF.md and the one-offs `total`.
- GOAL.md log is now one file per entry in docs/ux/log/; the batch table has no state column.
- Batch PRs leave their handoff in docs/loop/handoff/ux-<batch>.md (loop-guard accepts any docs/loop/handoff/ file), not HANDOFF.md.
- docs/frontend/one-offs.json: no `total`, one entry per line with a blank line between, zeros kept (never deleted). Git merges changes one unchanged line apart, so PRs lowering different files merge cleanly (tried on a scratch repo: adjacent lines conflict, blank-separated do not). Written by `python packages/engine/tests/test_design_scale.py --write`.

- Tip opens towards the middle near a screen edge (tip.tsx client, data-edge; blocks.css). Checked at 390: /library and /setup/curriculum/sign-off tips open start-anchored inside the screen; a tip pinned at the right edge opens end-anchored (94-382 px), no sideways scroll.
