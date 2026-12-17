# 0254: A topic marked taught stays in the class's own grade and below

Date: 2026-12-17 · Status: accepted (Nimish, 17 Dec 2026, project chat: "let's just go ahead and finish these things")
Goal: none — closes ADR 0253's open item; proved by packages/engine/tests/test_taught_per_class.py and tests/u31-topics-are-operations.spec.ts

## Context
- `say_taught` with no skill said "taught" of every skill of the topic, whatever its grade. My day's "Mark a topic taught"
  (ADR 0253) asks per grade, but saying yes still taught a young class the top grade's skills of that topic: its papers,
  the question bank's counts and Make's topic shortcut could then reach skills the class has never met.

## Decision
- Migration 20270504090000: a whole topic said taught covers the skills of the class's grade and every lower grade
  (a lower grade's skill is the ground the class's own stands on). A higher grade's skill is left as it was.
- "Not taught" is still said of every skill of the topic, and a skill named alone is said as before.
- A skill with no grade, or a class whose grade is unknown, keeps the old reading.

## Consequences
- Nothing to clean on live: on 17 Dec only two classes had said any skill taught, none above their grade.
- Read-scan runs: `finished_at` is now the clock time the reading ended, not the start of its transaction (a run read for
  three minutes looked as if it had run from its first upload, three days earlier).

## Addendum, same day: taught is a log for what a person chooses
Nimish, 17 Dec 2026: "The topics, the questions should be just there irrespective of mark as taught ... Mark as taught is
just like a log"; then "When the system definitely makes the papers, obviously that should have the filter."
- The question bank (/library, /setup/question-bank) shows every ready question of every skill; its totals count them all.
- Make's topic shortcut offers every skill of the topic (hand-picking already could, ADR 0081).
- Papers the engine chooses by itself (home papers, a child's next step: `shelf.catalog`) keep to what the class was taught.
- Saying taught is kept as a record (My day's "Mark a topic taught", Curriculum's "Not taught yet").
