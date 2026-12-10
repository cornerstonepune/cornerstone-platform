# 0203 — An objective shows the topic name educators taught it under ("Taught as")

Date: 2026-12-10
Goal: none — a display rule.
Status: ACCEPTED. Nimish, 10 Dec 2026 07:30 IST: "we might have to store and show the old articulation of topics (like
2 digit + 2 digit addition) along with their new articulation … so that the educators don't get confused".

## Context
The objectives (ADR 0195) carry new wording. Educators have taught, set papers and read reports under the skill map's topic
names ("2-digit + 2-digit", "3-digit + 2-digit"). Those names already exist: `skill.name`. Every question kind now links to
one objective (`question_objective`, live), so each objective's old names are the names of the skills whose kinds link to it.

## Decision
1. Nothing new is stored. An objective's "taught as" names = distinct `skill.name` of its live `question_objective` rows,
   joined " · ", leaving out a name equal to the objective's title (`apps/web/lib/taught-as.ts`).
2. Shown in the quiet caption under the objective's words, "Taught as: …", by the kit part `TaughtAs`
   (`apps/web/components/taught-as.tsx`): the child's map (SO-child-map) and the sign-off page (SO-curriculum-signoff,
   Cambridge links and question kinds). The assessment report already leads each part with its question type's words and
   puts the objective under it, so both names show there already.
3. The report's item → objective join and the sign-off page's example questions take legacy questions by their rung's
   skill (ADR 0201), like `item_objective`.

## Undo
Drop the `TaughtAs` cells; nothing in the database changes.
