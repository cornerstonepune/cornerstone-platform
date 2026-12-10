# 0212 — Right on one paper is "got it, confirm next paper", not "practising"

Date: 2026-12-10
Goal: none — a rule, proved by `packages/engine/tests/test_graph_rule.py::test_observers_are_days_and_adults_who_saw_it`, `packages/engine/tests/test_calibration.py::test_the_shared_rule_is_the_goals_rule_case_by_case` and the two cases of goals/gr1-state-from-recent-evidence.yaml that now say got_it_confirm.
Status: PROPOSED. Nimish's card, 10 Dec 2026 02:08 UTC: "Got it, confirm next paper": a child at or above
`next_sheet.promote_at` on one paper sees green; the two-day rule for secure stays.
Amends ADR 0086 (the states are rows) and goals/gr1 (state from recent evidence).

## Context (live, 10 Dec)
- 149 of 205 written skill states said "practising" (amber) at 88% right on average. The rule put every level under
  `state.secure_min_answers` (6) answers or `state.min_days` (2) days in "practising", whatever its share, so one paper,
  however well done, could never be anything else. Parents and educators read it as "not there yet".

## Decision
- A new state `got_it_confirm`, words "got it, confirm next paper", green, between `practising` and `secure_to_recheck`
  (weakest first). It is the share and the latest paper at or above the bar with an adult count that is enough, but too
  few answers or days for secure. Below the bar, or seen by too few adults, is still `practising`.
- It still `needs_work` (the next paper works on it, which is what confirms it), `nearly` (a parent report may call the
  set nearly secure), severity 4 and the Friday card's practising group, as `secure_to_recheck`. It is not "strong".
- One migration: the row for every school (`internal.school_states`, so a new school has it too), the rule
  (`graph_state_of`, shared by the skill graph, levels and the objective states), and every child's written states
  rebuilt once by it.
- The child map (`/growth/[id]/map`) counts a row by its state's colour, never a state's name, so this state counts green.

## Consequences
- The colour green's count word is the school's setting `state.colours` ("secure"): a count of green rows says "secure"
  and now includes this state. Renaming it "got it" is one setting row; left to Nimish (pages and tests read the word).
- Nothing else names a state in code; every page reads `child_state`.
