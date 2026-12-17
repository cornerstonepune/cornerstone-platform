# 0253: The question bank is chosen the way a teacher looks; "taught" is asked per grade

Date: 2026-12-17 · Status: accepted (Nimish, 17 Dec 2026, in the project chat)
Goal: none — a page and query change asked for in chat; proved by tests/s5-question-bank.spec.ts and tests/u230-curriculum-map.spec.ts

## Context
- Nimish, 17 Dec: "you have just enlisted questions. These questions ideally should have a subject, topic ... so someone can filter";
  "this any kind filter is absolutely not making any sense"; "39,992 ready to print of the bank's 48,902 ... what does it even mean".
- The 8,910 were ready questions of skills no class had been marked taught; nothing was broken.
- Achal sir asked where "mark as taught" went. My day asked every class of every topic: Grade 1 of 13 topics (Grade 3 English among
  them), every nursery class of every maths topic. The Curriculum tabs had no door to the skills not taught since the 13 Dec cut.

## Decision
- /library: Grade (opens on the person's own), Subject, Topic, Skill, each a dropdown with counts that narrow; Level as tags with counts.
  Until a skill is chosen (or words typed) the table is the skills with a count per level, each a link. A chosen skill lists its newest
  200 questions and says how many there are. No Kind or Shows filter, no "of the bank's" line, no worksheet codes, no pages of eight.
- My day's "Mark a topic taught" asks a class only of topics with skills of its own grade, none taught yet.
- Curriculum tabs gain "Not taught yet" (/setup/curriculum/skills?status=notTaught).

## Consequences
- s5, e2e and u230 specs follow the new page and tabs. Hand-picking any skill in Make stays open (ADR 0081).
- Open: marking a whole topic taught still marks every grade's skills of it for that class (say_taught by topic).
