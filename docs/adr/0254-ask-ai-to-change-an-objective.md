# ADR 0254: Ask AI to change an objective, on the Curriculum Map's Edit objective

Status: accepted (Nimish, 17 Dec 2026 14:26 UTC, in the project thread: "There needs to be like again a chat window which helps
an educator make any changes and says to speak with AI ... a good quality model. Maybe it can be Gemini also")
Goal: none — proved by packages/engine/tests/test_objective_suggest.py, and on the server by `engine eval objective_suggest`
(the engine-eval workflow) at its bar, every fixed case
Screens: S32-curriculum (Edit objective column)

## Context
Edit objective used to open the old tree's side panel; since PR 1675 it opens in the map's own right-hand column with the
objective's words, subject, unit and grades. Nimish wants an educator to be able to say in plain words what should change and
have AI propose it, instead of rewriting the sentence by hand.

## Decision
1. **A proposal, never a write.** `POST /curriculum/edit/objective/suggest` (actor, code, ask) answers `{before, title, why}`.
   The educator reads it and presses "Use these words", which saves through the ordinary edit door
   (`/curriculum/edit/objective`, CP-70), so the history, the undo and the person's name are the same as a hand edit.
2. **Same gate as an edit**: only a coordinator (`curriculum_edit._guard`). An ask is at most 500 letters.
3. **The model reads only the objective**: its words, subject, grade(s), unit and the Cambridge lines it meets or partly meets.
   No child, no name, no mark. The educator's words sit between markers and are treated as a request about wording.
4. **Code checks every proposal before anyone sees it** (`objective_suggest.problems`): starts "The child", one finished
   sentence, at most 30 words, not the same words as before. A proposal that fails is refused in words ("try saying it
   another way"), never shown.
5. **Model: claude-sonnet-5-5, effort low** (purpose `objective_suggest` v1), the model the curriculum's writing step already
   uses (`curriculum_map_propose` v3). Gemini (the second reader of the maths web, ADR 0225) was considered: cheaper, and its
   free tier would cost nothing, but the repo has no quality reading of it on curriculum wording, and one sentence per ask
   costs well under a rupee on Sonnet. A Gemini row can be added as v2 and scored by the same eval if cost ever matters.
6. **Eval before it counts**: six fixed cases (`supabase/seed/objective_suggest_gold.json`: add detail, use objects, school
   words "exchange/regroup" not "borrow", shorten, make vague precise, refuse to add a Cambridge code), bar
   `eval.objective_suggest.passed` = 1. v1 is seeded inactive; the engine-eval workflow scores it (purpose objective_suggest,
   version 1) and a second change makes it active once it meets the bar (CLAUDE.md: a prompt is scored before it is active).
7. One ask, one answer, as many times as the educator likes ("Ask again"). Not a multi-turn chat: each ask starts from the
   objective as saved, which keeps every proposal traceable to one flow_run row.

## Consequences
- Until v1 is active the column says the AI helper is not switched on yet; the hand edit form works throughout.
- The row loads on the next deploy (`engine load --settings`). Each ask writes one flow_run row with its cost; the day's model
  budget (`llm.daily_budget_inr`) applies.
- If the model is down or over budget the column says so and the hand edit form still works.
