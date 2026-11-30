# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (context full) · **By:** coordinator (Fable 5.2, then Opus 5.5) · **Branch:** plan/science-resources (no PR)
**Milestone:** none in PROJECT.md for this. Active work: Grades 1–4 consolidation.

## State
- **Grades 1–4:** READ docs/loop/notes/g1-g4-consolidation-brief.md first (goal, live data, scoreboard, database plan, examples and stop
  rules, gates). Scoreboard SQL beside it, run on live 30 Nov. ADR 0122 (borrowed skill files), ADR 0124 (examples, stops; direction only).
  Nothing scored, tuned, migrated or changed on live. ADR 0119 and the workflow spec are on origin/plan/learning-map.
- **Science:** both prototypes moved to cornerstonepune/cornerstone-science (ADR 0123); their state and next step are there. Nimish wants real
  photos / 3D models, not procedural art. Separate exercise: keep it out of Grades 1–4 work.
- **My Day navigation:** docs/loop/notes/my-day-navigation-2026-11-30.md (4 causes, a shape, 4 draft tickets); not reproduced live.
- **M7:** superseded. #958 is live data; ADR 0119 says no screen reads it. #954 closed 30 Nov by this session. #956 open and conflicting,
  carries a second ADR 0117, and this branch contains its commits: renumber (0121 kept for it) before any PR from here.
## Tests
- `tests/test_promises.py` after ADR 0124: 5 passed. Nothing else run; CI on #956 not re-run.
## Next step
1. Nimish answers section 8 of the brief. Then, in a worktree off main (not this branch): goal file, gate 0 ADRs and migrations via `loop plan`.
2. Navigation: Nimish yes/no → ADR 0120, redraw S2/S3/S6, tickets T-a..T-d.
## Needs Nimish
- ANSWERED 30 Nov: goal and order "Yes, start gate 0" (running as `loop plan` in an isolated clone, branch plan/g1-g4-gate0); push gate 0 when ready:
  "yes push it" (that clean branch as a PR only; not this branch, no merge, nothing on live); he will mark examples himself, wants fewer than 240.
- MARKING SHEET (45 rows, private): https://claude.ai/artifact/PQJseefwEQ7xgGvoSAZRgE ; marks in its store, collection `objective_marks` (ArtifactData);
  real save tested. Held 15 (never shown to a maker): the codes in ADR 0124. Asked Nimish: are the 72 skills also the topics? (recommended yes)
- GATE 0: pass 1 let 8 of 10 bad-row probes through (scratchpad probe.py, container gate0-verify-pg on 54339); pass 2 running in the clone. Not pushed.
- MARKING SHEET DROPPED by Nimish (ADR 0124, end). OPEN, his question: the 72 are topics, not skills; proposal put to him: topic = where, NCF competency = skill, capability = how.
- `skill-link` must become one home with a "none fits" answer and a new answer key before it places anything (ADR 0122 correction).
- Open: brief section 8 (two tables, money ceiling, #956). How many examples. Navigation shape.
## Blocked / don't repeat
- NOT PUSHED on purpose: the repository is PUBLIC, and local commit 97d5e237e has outside-framework wording counts kept private elsewhere.
  Ask Nimish before any push of this branch; earlier commits (to 15d7c0d65) are already public, pushed by the flower session.
- Query live (Supabase cornerstone-cloud, read-only) before calling a count unknown. Never edit gold, planted-bad, smoke, contract or bars.
- Bars are not raised to 0.90. Don't touch plan/k1-pilot-offers. Next free ADR: 0125. The hook blocks Bash text quoting the approval command.
