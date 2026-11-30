# 0127 — Between the Grade 2 and Grade 5 outcomes the school has its own graph, built one grade and subject at a time

Date: 2026-11-30. Status: direction accepted (Nimish, 30 Nov 2026: "the grade 2 and the grade 5 outcomes is what we map our curriculum
against. But between grade 2 to grade 5, we can have our own knowledge graph, skill graph, and the sequence in which we teach
children"; "do one grade, one subject that gets approved, we do another grade"). The edge names and the table are proposed, not accepted.
Goal: none — proved per unit by docs/loop/notes/g1-g4-scoreboard.sql limited to that grade and subject, and Nimish's approval of the unit.

## Context
Grade 4 has one child, who learns with Grade 3; classes stay flexible. So the Grade 4 syllabus tab being a copy of Grade 3's is a shared class,
not a mistake, and an objective is not owned by one grade.

## Decision
1. NCF's end-of-Grade-2 and end-of-Grade-5 competencies are the fixed points. Between them the order is the school's.
2. An objective is one node, taught in one or more grades (`also_bands`, which exists), never copied per grade.
3. Nodes are joined by edges (proposed): **before** (must come first; few, with a reason), **side** (same topic, same level: another way in, or
   taught together), **cross** (another topic or subject that uses it or feeds it).
4. Work goes one grade and one subject at a time: gather, sort, place, join, check, show. Nimish approves the unit, not its rows. The next
   unit starts after that. Order proposed: Grade 1 maths, Grade 2 maths, Grades 3 and 4 maths together, then the next subject.

## Open
- What "side" and "cross" mean to Nimish; which table holds an edge (`skill_prerequisite` joins question sets or old skills, never objectives;
  all 282 rows are proposed, 0 confirmed).
- A model gets the direction of "before" wrong often (science research, 30 Nov), so a before edge needs a source or a person.
