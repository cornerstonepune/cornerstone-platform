# 0119 — The Grades 1–4 map is rebuilt as three maps that meet at the evidence

Date: 2026-11-30. Status: accepted in direction (Nimish, 30 Nov: "I'm aligned with all your recommendations").
Not accepted yet: the teaching chain and the one table (below), which answer the question Nimish asked next.
Goal: none — proved by the maths pilot's checks (below), before any other subject moves.
Supersedes, once the maths pilot passes, the word roll-up of ADR 0115 and 0117 (`objective_profile_group`).

## Decision
1. **Three maps.** Knowledge (subject → skill → objective), capability (the 8 capabilities and 24 "I can" groups, through
   behaviours an educator sees), character (the three words, as dated moments and the child's own words). They meet only at
   the evidence. A topic or a skill never awards a word.
2. **Character is never scored, charted, ranked or rolled up**, on any screen.
3. **72 skills in 11 subjects replace the 244 for G1–G4**: 17 ladders, 37 checkpoints, 18 portfolios. Every old skill has a
   recorded home. The list should not grow past 80. An objective has exactly one skill.
4. **NCF and Cambridge attach sideways to an objective** (meets, partly, beyond, prepares, or none with a reason), signed by
   a person. Objectives are the school's own words. Outside wording is stored only where its owner permits it.
5. **Secure = 8 of the last 10 right over two dates or more**, then a later recheck makes it kept. Not taught = blank.
6. **Under 10 educator-entered judgements per child per term.**
7. **One clean-up, maths first.** Nothing is deleted: an old row retires with a pointer to its new home and no child's
   evidence is lost. The other subjects follow only when maths passes: two educators place a blind sample alike at least
   80% of the time, no step repeats, every confirmed answer lands, and one child's page shows what they can do, what
   changed and what comes next.
8. **Draft → checked → signed → live → retired.** Screens read signed rows only; one named person signs each subject. A new
   layer goes in only when an old one comes out.
9. The child, class and curriculum screens wait for the maths pilot. Other front-end work does not.
10. K1 and K2 are out of scope.

## Proposed, waiting for Nimish
- **The teaching chain.** An objective carries a big idea and a teaching card (real-life hook, do, name, practise, apply,
  explain), activities that serve it, one project across several objectives, its question set, and for each known mistake
  the activity that mends it. One objective has one question set; in maths the engine's skill set is the objective.
- **The one table.** A view with the objective as its row. Each fact is stored once, in its own table.

## Why
Audit of 30 Nov (AI-read; a blind second AI reading of a sample; no educator yet): about three in ten objective→skill links
are unsound; 410 objectives repeat an earlier one (54 of 60 sampled confirmed); of the skills, 116 stay, 72 merge or split,
50 are preschool, 6 drop. 726 of 1,667 objectives have no activity; 925 of 1,312 activities are inferred, not an educator's
plan; none of the 155 question sets points to an objective. The page: claude.ai/artifact/SUHZ22oWk7NUjdgPvzcRG7

## Added the same day: the system comes first (Nimish, 30 Nov)
"Not develop any of this till the time we have a system. And once we have a system, then all of this just goes through
that system." So decision 7 changes: there is no clean-up by hand and no session-made rows. The clean-up is the system's
first job.
- **The system:** one workflow that takes a grade and a subject, topic or objective and produces that topic's rows of the
  one table as proposals: objectives, skill, order, NCF link, teaching card, activities, questions, mistakes, behaviours.
  Fixed stations in a fixed order; each station is one seeded skill (instruction, contract, gold, bar) or code. A person
  signs in the queue; only signed rows are read. An edit becomes a gold case.
- **It is mostly there, switched off.** `supabase/seed/skills/` holds 11 skills with gold (learning-objective, activity,
  materials, behaviour, question, rubric, topic, placement, skill-link, skill-group, capability-link); one is active
  (placement); none has a recorded score on main. `curriculum_proposal` holds 12,687 proposals, about 2,300 waiting for a
  person. The debt came from going round it: the 16 Nov pass (DECISIONS-LOG, "rule 7 bent") and the 26 Nov mapping of
  #958 were both made by sessions, not by scored skills.
- **Not built yet:** the run that chains the stations for one topic, the teaching-card and alignment stations, the
  one-table view, the guard that refuses a row no skill version or person made, and the screen to start a run and sign it.
- **Next:** a one-page spec and goal for the system, for Nimish's yes, before any ticket. First topic through it:
  maths, addition and subtraction.

## Added the same day: maker and checker, not a signature on every row (Nimish, 30 Nov)
"Don't make a system where all of this will need to be constantly approved. Build a system that has a simple maker
checker mechanism." This replaces decision 8's "screens read signed rows only; one named person signs each subject", and
for curriculum rows made by this workflow it replaces ADR 0099 (a link nobody confirmed is read by nobody).
- A row is made by a maker (a scored skill), passed or refused by a checker (a second model with its own instruction, plus
  code), and published at once, marked machine-checked. A refused row is retried once, then held; it is never published.
- A person approves the recipe, not each dish: each station's answer key is marked once, and a version runs only with a
  passing score, including its checker's catch rate on planted bad answers.
- The checker is measured: a blind sample of 30 published rows is read by a person for a station's first two topics;
  afterwards educators' edits in use are the measure. An edit becomes an answer-key case and marks the row educator-seen.
  A station whose edit rate passes its limit switches itself off.
- Why: every earlier version stopped at the signature (1,848 claims, 0 signed; about 2,300 proposals waiting). Why the
  checker must be measured: the 16 Nov machine pass was code-checked and 5% second-reviewed, and about three in ten of its
  links are unsound.
- Unchanged: character is observed by people and never machine-made; a child's evidence is confirmed as before.
