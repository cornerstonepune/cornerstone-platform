# 0203 — An assessment's report groups by objective and kind of story, and says each mistake from the child's own answer

Date: 2026-12-10
Goal: none yet — proved by a new screen test replacing the old-design assertions of `u185-assessment-diagnosis.spec.ts`.
Status: PROPOSED. Nimish, 10 Dec 07:33–07:39 IST: "everywhere it says legacy – keep practising", "all these parts are so
confusing … where is any report/analysis", "don't solve it piecemeal, solve it properly". Drawing:
`/mnt/project-files/assess-report/mock-v3/` (child.html, class.html). His card 10 Dec 02:08 UTC: one paper at or above
the strong share reads "Got it, confirm next paper"; the two-day rule for secure stays.
Amends ADR 0182 (parts by question type) and ADR 0181 (the score-sheet layout).

## Context (live, 10 Dec 02:00–02:15 UTC)
- A part was `item.template`. 867 of 1,736 confirmed answers are on template `legacy`, so a whole old paper read as one
  part called "legacy". A G2 paper was usually one template and one objective, so it was one part too: no analysis.
- The report joined `question_objective` itself on (skill set, template); it never read `evidence_objective`, the one
  shared link view (ADR 0197 item 3), so ADR 0201's legacy links could never reach it.
- A mistake was shown by its stock example (`misconception.description`) and a shorthand hint, not by the child's answer.
  On the G2 two-step paper only 5 of 49 wrong answers matched an item's stored mistake values.
- "Wrong 0" stood beside "wrong, working shown 5"; three sections repeated the same objective.

## Decision
1. A part is the objective an answer reaches through `evidence_objective` (one row per evidence: one per answer read
   here). An answer with no live link counts under its rung's skill name, else "Other questions". A question type whose
   code is `legacy` is never words.
2. Inside a part, the kinds of story the questions state (`item.spec.structure`) are counted when the part has two or
   more, in the words of the seeded setting `report.story_kinds` (a kind without words is not shown).
3. Verdicts per part and per kind on this paper keep ADR 0182's thresholds, said as "Got it on this paper" / "Getting
   there" / "Keep working on it", green and amber only. A paper with more than 40% blank gets no verdict: "check paper".
4. Each wrong answer is worked back from the person's reading: the engine's mistake predictors
   (`assess/misconceptions.py`) are run step by step on the question's numbers, and the matched step is shown as
   arithmetic ("90 − 12 = 78, the first step"). Where no predictor matches, the page says so and points to the paper.
5. The layout is the drawing: one boxed page a child (band, one-line summary, strong points / effort next / what the
   paper checked side by side, mistake cards, question tiles), one A4 page each in print; the class page leads with
   teaching groups and papers to check, then one child × kind table.

## Undo
Revert the web read (`lib/queries-assessment-report.ts`) and the pages; delete the setting `report.story_kinds`.
No table of answers changes.
