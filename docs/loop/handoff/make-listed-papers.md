# Handoff: papers from a list (28 Dec 2026)

- What: `maker.make_listed`, `POST /papers/listed`. Each paper holds exactly the questions listed, in order, and waits
  for approval. All or none; the same list sent twice makes its papers once. A class's papers of one `group` are one assessment.
- Why: the January evaluations (what comes before division, and skill gaps, Grades 1 to 4) need each child's own
  chosen questions, which the Make page cannot ask for. Nimish asked for them on the platform on 28 Dec.
- Proof: `tests/test_maker_listed.py`, `tests/test_contract.py`.
- Next: send the list once the engine is deployed, check each paper against the list. Nothing prints before approval.
