# 0201 — A legacy question's kind is its rung's skill, so the answers on the old papers reach an objective

Date: 2026-12-09
Goal: none — a rule, proved by `packages/engine/tests/test_link_questions_legacy.py`.
Status: ACCEPTED under Nimish's overnight ask (9 Dec 2026, 23:03 IST: "all the assessments that have been marked so far,
all the children … properly linked"), the thread's recommended option taken by his standing rule (9 Dec 07:07 IST: threads
take their own recommended answers). To confirm in the morning.
Amends ADR 0195 item 3 (one link per kind of question) for questions made before skill sets.

## Context
Live, 9 Dec 22:50 UTC: 929 of 2,014 confirmed G1–G4 maths answers reach an objective. Every one of the other 1,085 is on a
LEGACY question: `item.skill_set_code` null, `template` 'legacy' (G2 573, G3 439, G4 38, G1 35). A link is keyed by
(skill set, template), so no link could reach them, and those children's objective states stayed empty.

## Decision
1. A legacy question's kind is (its rung's skill code, 'legacy'). Skill set codes are skill codes, and a rung names one
   skill, so the key is the same shape and never meets a real kind (no real kind has the template 'legacy').
2. `engine curriculum link-questions --grade <G>` plans these kinds beside the others: the same shortlist (the skill's
   registry links), examples from the rung's active legacy questions, maker + separate checker, `checked`; gate G1
   (`curriculum_sign_g<N>`) makes them live. One objective per rung's legacy questions: the old papers' questions on one
   rung are judged together, like any kind.
3. `item_objective`, `evidence_objective` and the child's objective window (`graph_level_window(p_child, true)`, read by
   `graph_objective_states`) read the key `coalesce(item.skill_set_code, rung's skill)`. Two views and one function.

## Undo
Retire the `question_objective` rows whose template is 'legacy', or re-create the two views and the function from
20270316090000 and 20270320090000. No table or row of answers changes.
