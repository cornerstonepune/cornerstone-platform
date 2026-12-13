# ADR 0222: every AI step has a rubric and a capped maker-checker loop

Date: 2026-12-13 · Status: accepted (Nimish chose "Rubrics + loop first" and "Yes, push the plan branch", 13 Dec 04:20 and
04:38 UTC; plan: artifact FE7sMsVnGiJPVVkmNpEXwc)

Goal: none — stage 0 of the maths engine plan, a way of running every step; proved by `packages/engine/tests/test_rubric_loop.py`
and, on live, by the lesson checker's eval (`skill_eval_lesson`) meeting its bars with the new settings.

## Context
The WRITE machine drafted, checked by code, asked a checker, and retried once. On live (10-13 Dec) the lesson checker wrote
557 faults in 381 different wordings, and 29% cited no line of the standard ("real-life Indian context" 64 times, though the
standard never asks for it). A checker that can fail work on a rule it invents is not calibrated: the maker cannot learn
from it and the score means nothing. One retry also gave up on work that a second, named fault list would have fixed.

## Decision
- A skill's rubric is the numbered lines under "## The standard" in its sheet. With front matter `rubric_strict: true` a
  checker fault counts only when it cites one of those lines ("3. ...", "Line 3", "Rule 3"); the others are kept on the
  outcome as `off_rubric` (to read and to fix the standard or the checker), never as a refusal. `by_rule` counts faults per line.
- Front matter `rounds` (default 2 = today's one retry, capped at 3, `machines.MAX_ROUNDS`) is how many maker-checker rounds
  a WRITE step may use. The loop stops early when a round faults the same lines as the round before: another round would
  not move it. Code-only refusals keep their own `code_retries`.
- A check code can make is code, not a model call: the lesson rule "every keyword is said in a step" (lists `keywords_said`).
- Runs price their worst case with every round (`lessons._worst`), so a spend ceiling still stops before it could be passed.
- Lessons switch over first (`rubric_strict: true`, `rounds: 3`, `keywords_said: true`). Every other WRITE skill keeps its
  settings until its own eval is scored with them on.

## Consequences
- The lesson test fixture's good lesson now says its keyword "add" in a step, and its made-up checker fault cites line 3: the
  old ones broke the rules this ADR enforces. Lesson worst-case prices in three tests rise with the third round.
- A third-round failure counts against the prompt (it goes on the step's score card, stage 1), not the item alone.
- Not yet: rubrics written as good/bad examples per line, checker calibration on human-labelled gold per step, learning from
  educators' edits. Those are later stages of the same plan.
