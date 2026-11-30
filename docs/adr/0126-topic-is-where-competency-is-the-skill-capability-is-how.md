# 0126 — A topic is where an objective lives, an NCF competency is the skill it builds, a capability is how the child thinks

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026, on "topic = where, NCF competency = the skill, your 8 capabilities = how":
"Yes, this makes a lot more sense").
Goal: none — proved by docs/loop/notes/g1-g4-scoreboard.sql, whose checks change with this ADR (below), before any topic is switched on.
Changes ADR 0119 decision 3 ("an objective has exactly one skill" of the 72).

## Context
The list of 72 "skills" mixed things a child learns about (money, time, shape, chance) with things a child gets better at (solving
problems, scientific enquiry, composing). Nimish: "all these things are more like topics than skills ... how is chance a skill?"
NCF-SE 2023 publishes the skill layer: curricular goal, competency, learning outcome. We hold it (69 Foundational and 127
Preparatory competencies; maths: 14 under CG-8 and 19). It names no chance or probability competency for Grades 1-5.

## Decision
1. **Topic: where.** Every Grade 1-4 objective has exactly one topic, its only home.
2. **Competency: the skill.** Every objective has one main NCF competency of its stage (Foundational for Grades 1-2, Preparatory for 3-4), or
   "none" with a reason. A competency is an end-of-stage point and has no grade; an objective is a step towards it.
3. **Capability: how.** Optionally one of the school's 8 capabilities. Character is still never scored (ADR 0119 decision 2).
4. A child's skill is the evidence of the objectives that point to its competency. Evidence stays on the codes it was recorded
   on; nothing is rewritten.
5. An activity, event or project (a Ganit Diwas station, naming Ramanujan in Grade 1) is not an objective.

## Open
- The topic list: the 72 sorted into topics and abilities. In languages some strands (reading fluency, handwriting) are abilities.
- Which table holds the topic. `topic` has 14 rows; children's marks hang on `registry_skill`. Decided with gate 0's rework (ADR 0125).
- Subjects and steps NCF does not cover need "none, with reason", counted and shown, never forced.
- The exam for placing in a competency: NCERT's own Foundational learning outcomes, printed under each competency for Grades 1 and 2.
  Private copy; not in this public repository. Grades 3-5: no source found yet.
