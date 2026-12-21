# Handoff: nightly-green-1221 (21 Dec 2026)

- What: the last reds of the nightly after PR 1750. The nightly of 21 Dec (run 50698426347, main 3cd5cbe) failed 3 tests:
  u200:57 (child map objective click) and two engine tests in test_work_ask. u78:296 (paper sign-off) passed.
- u200, a real defect: the objective dialog's read (`objectiveOverTime`, lib/queries-child-map.ts) joined
  `evidence_objective` and `graph_answer` (both views over every child's answers, with `answer_left_out`) and on CI ran
  past the 7 s statement limit: the click's page threw ("canceling statement due to statement timeout", React #441 in
  the browser) and the address never changed. It now reads the child's answers on the objective first (materialized),
  then their graph rows by child_id. Found by logging what the browser asked after the click (the test keeps that log
  in its failure message and as an annotation).
- test_work_ask: PR 1749 switched work_ask v1 on in the seed (16/16 on the server); the seed test now expects it on, and
  the 503 test switches the prompt off itself.
- Not verified: the old query's plan on CI (it was never slow locally); proof is the CI full run.
