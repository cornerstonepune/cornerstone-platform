# Handoff: papers from a list (28 Dec 2026)

- What: `maker.make_listed`, `engine week listed` (JSON on standard input). Each paper holds exactly the
  questions listed, in order, and waits for approval. All or none; the same list sent twice makes its papers once.
- Why: the January evaluations (division baseline and skill gaps, Grades 1 to 4) need each child's own questions plus four that every child
  shares, which the Make page cannot ask for.
- Proof: `tests/test_maker_listed.py`.
- Next: the workflow that runs it on the server is a protected file and waits for Nimish's yes on a `plan/` branch. After that, run it with the list, check the copies are waiting, then void the 67 unused December evaluation copies.
