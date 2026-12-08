# 0182 — An assessment report diagnoses before it counts

Date: 2026-12-08
Goal: none — a screen, proved by `apps/web/tests/u185-assessment-diagnosis.spec.ts`.
Status: PROPOSED (Nimish, 8 Dec 2026, on ADR 0181's live reports: "this is not what I meant ... a report where every question,
because it's linked to a skill, a learning objective, the system would generate a report where the child is lacking, what is
the child good at, where are the conceptual errors ... both at a class level for that particular assessment and at a child level".
Outline and limits posted to him the same day; his choice on the card is recorded here when made.)
Amends ADR 0181 (the score sheet becomes the evidence under the diagnosis). Keeps 0181 items 2, 3, 5, 7, 8.

## Context
What the data can and cannot say, checked 8 Dec on the seed: a paper tests one skill (skill set) at one level; its questions
differ by question type (`item.template` → `question_type.words`, e.g. "make both sides equal", "missing number") and by
signal (Conceptual / Procedural / Application). Every question of a paper carries the same registry skills, so the learning
objectives (`learning_objective_skill`) describe the paper, not one question. Each named mistake has a description and a repair
hint (486 rows). Each skill has a descriptor per level (`skill_level.looks_like`, 614 rows). The 282 prerequisite links are all
`proposed`: nothing may say "go back to" until a person confirms one.

## Decision
1. **The report leads with what the child understands**, in this order: in short (one sentence); strong here; not yet here;
   conceptual errors; what this level asks (the level descriptor) and the objectives the paper checks; then the evidence
   (ADR 0181's strip, grid and question list).
2. **Strong / getting there / not yet** is said per question type and per signal on this paper, from right answers over
   answers: at least `report.strong_share` is strong, below `report.not_yet_share` is not yet (seeded thresholds, never in
   code). Each verdict says how many questions it rests on. The child's state on the skill across papers (`child_skill_state`)
   is shown beside it, never replaced by one paper.
3. **A conceptual error is a named mistake**, shown with what it looks like (`misconception.description`), the child's own
   answers that show it, and what to do (`repair_hint`). Seen at least `state.repeat_min` times on the paper it is a
   **pattern**; once, it is "seen once: may be a slip". A wrong answer with no named mistake is counted as "no cause named",
   never guessed.
4. **The class report** says the same for the class: one sentence; per question type, the children in three teaching groups
   (ready to move on / needs practice / needs reteaching, by the same thresholds); per named mistake, how many children, what it
   looks like, what to do, and who. Groups to teach, never a ranking.
5. **Words come from rules over the school's rows**, not from a model (CLAUDE.md: a model only reads handwriting or writes
   words from a seeded, evaluated prompt). A model-written paragraph is a later decision.
6. **"Go back to" waits** for confirmed prerequisite links; the report does not show proposed ones.

## Consequences
- Two thresholds join `supabase/seed/thresholds.json`; the engine's deploy loads them (`engine load --settings`).
- The worth of "conceptual errors" depends on how many real wrong answers carry a named mistake; measure it on live.
- Follow-ups: a parent's copy (ADR 0181 item 8); a model-written summary; "go back to" once prerequisites are confirmed.
