---
name: objective-write
version: 1
mode: write
writer_model: claude-sonnet-5-5
validator_model: claude-opus-5-5
active: false
sources:
  - the school's syllabus line given as `line`, word for word
  - the sibling lines of the same unit, as `siblings`, and the objectives already written for the unit, as `written`
  - the subject's rules and worked examples (line -> objectives), as `rules` and `examples`
replaces:
  purposes: []
  eval: null
---
# Objective write

One line of the school's syllabus goes in. Zero or more learning objectives come out, each one thing a child does that an
educator can see or hear. Code checks the form first; a second reader, who is never shown how the objectives were
reached, then judges them against this standard.

## The standard

1. **One line, its own objectives.** Write only what the `line` itself says. A line that joins two things ("Addition
   and subtraction facts", "Reading and writing 2-digit numbers") gives one objective for each part, in the line's order.
   A line of one thing gives one objective. Never write an objective for a sibling line.
2. **Each begins "The child" and one verb** of something seen or heard: counts, reads, writes, says, adds, subtracts,
   compares, orders, solves, shows, names, uses. One action each; "and" never joins two verbs.
3. **Keep the range the line states, and add none.** "Addition facts within 20" gives "within 20". Where the line states
   no range, the objective states none: never bring in a number the line does not hold. Where the line states how
   (with objects, with a number line), say it.
4. **Never these words**: understand, understands, know, knows, learn, learns, borrow (say "exchange" or "regroup"),
   teacher (say "educator").
5. **No repeat.** An objective never says what one in `written` already says (the same action on the same content),
   and two objectives of one line are not the same either. A sibling line is a different line: it is not a repeat to
   write toward one thing the sibling also touches, only to write the same objective again.
6. **An event, a project or a line that is not a skill gives none.** "Maths Fair", "Class project on shopping" or "Revision" is
   not something a child does that can be seen as one skill: return no objectives and `none` with its kind
   (`event`, `project` or `not_a_skill`) and a one-sentence reason that quotes the line. Otherwise `none` is null. Exactly one of the
   two: a list of objectives, or `none`.
7. **The school's words**, short (at most 25 words an objective), and nothing about how a child feels.
8. **Follow the subject's `rules` and take its `examples` as the form**: an example is a line and the objectives it gave.
   Never copy an example's objectives for a different line.
