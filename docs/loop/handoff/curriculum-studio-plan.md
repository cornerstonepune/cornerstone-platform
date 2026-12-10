# Handoff: Curriculum Studio plan (ADRs 0210, 0211, drawing SO-curriculum-studio)

- What: the plan-side files for the Curriculum Studio (spec #1389, tickets #1390-#1400): ADR 0210 (built with
  mattpocock/skills @ 1fffdf0 inside the repo guard), ADR 0211 (steps as rows, build record, append-only fix log,
  `studio` right, old names beside new), and the six-screen drawing design/wireframes/SO-curriculum-studio.html
  (waived SO-* screen: built first, Nimish reviews after).
- Code lives on claude/project-thread-3sp5uu (integration branch), ticket 01 merged there.
- Next: tickets 02 (home) and 03 (run view) on the integration branch; 05 (prompt split) waits until the maths lesson
  runs are finished so it cannot change a live prompt mid-run.
- Open: Nimish's OK to add `studio` to the Curriculum lead's expected rights in tests/holdout/test_role_seats_hidden.py.
