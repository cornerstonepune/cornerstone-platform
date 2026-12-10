# Handoff: Curriculum Studio, tickets 01-04 (#1390-#1393)

- Built with mattpocock/skills @ 1fffdf0 (ADR 0210): implement-spec on integration branch claude/project-thread-3sp5uu,
  one fresh subagent per ticket with tdd, two-axis blind review, one fresh fixer. Eval notes in the Studio project files.
- What works (local copy, tests): Studio home (/setup/curriculum/studio), one build's run view with tabs Answers /
  Mappings / Prompt / Fixes and accuracy; fix an objective's wording (step 3), a framework link (step 4: keep, change,
  remove, add), a unit placement (step 5, refused for signed units); every fix in the append-only `curriculum_fix`
  ledger with the version that made the row; "AI kept as is" per step and per prompt version; estimate, start, pause,
  resume and rewrite-refused for steps 4, 5, 6, 8 reusing the engine's own step functions; campaign cap refuses first.
- Open to every role with the `curriculum` right (Nimish, 10 Dec).
- Migration 20270330090000_curriculum_studio.sql: additive, runs twice. Merging runs it on live: needs Nimish's OK.
- Known: engine core has 3 failures that predate this branch (test_people twelve roles vs curriculum_lead from #1340,
  test_skill_links_confirmed duplicate seed on a shared copy, test_web_identity lib/test-hooks); u13 three-click
  reachability already failing on main.
- Next: tickets 05 (prompt split, after the maths lesson runs end), 06 prompt page, 07 lesson page (ADR 0200),
  08 start a curriculum, 09 English proof, 10 textbook, 11 misconceptions.
