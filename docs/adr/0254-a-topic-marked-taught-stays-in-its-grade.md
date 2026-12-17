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
- Words already said stay: classes marked before today keep the higher grades' skills until someone says otherwise.
  Clearing them would rewrite people's recorded words, so it is not done here.
- Read-scan runs: `finished_at` is now the clock time the reading ended, not the start of its transaction (a run read for
  three minutes looked as if it had run from its first upload, three days earlier).
