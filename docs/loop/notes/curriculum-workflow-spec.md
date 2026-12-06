# The curriculum workflow — spec and goal (for Nimish's yes)

30 Nov 2026 · ADR 0119 · approved by Nimish on 30 Nov 2026; changed the same day to maker-checker with no row-by-row signing (his words: "don't make a system where all of this will need to be constantly approved"). After his yes it becomes a PROJECT.md
milestone and tickets.

## What it is
One workflow. **In:** a grade and a subject, a topic, or one objective. **Out:** that topic's rows of the one table, made by a maker, passed by a checker, and
published without waiting for a person. The same stations run in the same order every time, so the wording and the shape are the same
for topic 1 and topic 1,000. The clean-up of Grades 1–4 is this workflow's first job, topic by topic; nothing is cleaned
by hand.

## The stations, in order
| # | Station | Does | Made by | Today |
|---|---|---|---|---|
| 1 | Gather | Collects what NCF says for this grade and subject, and what the school already has: objectives, activities, question sets, answers | code | to build |
| 2 | Topic | Names the topic, or says which existing topic it is | skill `topic` | exists, off |
| 3 | Objectives | Writes or tidies each step: one thing a child does, each step different from the one below; marks keep, rewrite, merge, lesson or retire for every old objective | skill `learning-objective` v5 | exists, off |
| 4 | Place | One skill of the 72, the order, what comes before | skill `skill-link`, re-pointed at the 72 | exists, off |
| 5 | Align | The NCF competency it meets, partly meets, goes beyond or prepares for, with the reason; Cambridge the same when its text may be used | new skill `align` | to build |
| 6 | Teaching card | Big idea, real-life hook, the six moves, words to teach | new skill `teaching-card` | to build |
| 7 | Activities | Matches the school's own activities first; drafts one only for a gap; materials; four levels | skills `activity`, `materials`, `rubric` | exist, off |
| 8 | Questions | Joins the question set; says what is missing by level; each known mistake gets its mending activity | code, skill `question` | partly exists |
| 9 | Chance to see | The behaviours this topic's tasks let a child show | skill `behaviour` | exists, off |
| 10 | Checks | One home, no repeats, every step different, nothing orphaned, the school's words | code | partly exists |
| 11 | Checker | A second model with its own instruction, which never sees the maker's reasoning, passes or refuses each row with reasons. Refused: the maker tries once more with the reasons. Refused again: the row is held on a short exceptions list and not published | each skill's validator; the queue's `auto_passed` | exists |
| 12 | Publish | Passed rows appear in the one table at once, marked "machine-checked"; old rows retire with a pointer | code | to build |
| 13 | Learn | An educator's edit on a live row is saved, marks the row "educator-seen" and becomes an answer-key case. Each station's edit rate is counted; above its limit the station switches itself off until a new version passes | code | to build |

A station that is a skill is one instruction with a fixed output form, an answer key (gold), planted bad answers its
validator must catch, and a pass mark. It runs only while its current version has a recorded passing score. This harness
exists (`engine skill eval`, `supabase/seed/skills/`, `skill_bar.*`).

## Rules
1. No row reaches the one table except through a maker and its checker, or an educator's own edit. A guard in the database refuses the rest. No person signs row by row.
1a. A person approves the recipe, not each dish: Nimish marks each station's answer key once, and a version runs only with a passing score, including the share of planted bad answers its checker catches.
1b. The checker is measured, never trusted: for a station's first two topics a person reads a blind sample of 30 published rows; afterwards educators' edits in use are the measure.
2. Every row says which station and version made it, which checker passed it, and whether an educator has seen it.
3. A run is priced before it is made (`--estimate` exists), and never repeats work already proposed.
4. The same input run twice gives the same structure; where the words differ, the checks still pass.
5. A change to an instruction is a new version, scored before it is switched on. The old version's rows stay marked.
6. Children's names never enter any station.

## The interface
- **First:** one command, `engine curriculum build --grade G3 --subject NUM --topic "Addition and subtraction"`, and the
  existing proposals page for the exceptions list only.
- **Then:** a screen, "Build a topic": choose grade, subject and topic; watch the stations; see what was published and what was held; edit any row in place. It
  needs its wireframe approved first.

## The goal (each line passes or fails)
- G1 Every skill station has a recorded passing score for its current version; a station without one refuses to run.
- G2 `build` for Grade 3 maths, addition and subtraction, fills every column of the one table for every step, or names the gap.
- G3 Run twice, it gives the same objectives, skills and links for at least 9 rows in 10.
- G4 On a blind sample of 30 published rows from a topic the answer keys did not contain, a person finds at least 9 in 10 right; and each checker catches at least its bar of planted bad answers.
- G4a Fewer than 1 row in 10 is held on the exceptions list.
- G4b An educator's edit on a live row is saved as an answer-key case and marks the row educator-seen, proved by a test.
- G5 The checks find nothing: no objective with two homes, no repeated step, no question set without an objective.
- G6 A row that no maker and checker made is refused by the database, proved by a test that tries.
- G7 All 1,862 confirmed answers still count after the topic is published.
- G8 A second topic in another subject (Grade 2 Hindi, akshara and matra) runs with no code change, only seeded rows.

## Order of building
1. Stations 1, 3, 4, 10, 11, 12, 13 on the one maths topic: the spine, end to end. Proves G1, G2, G5, G6, G7.
2. Stations 5, 6, 7, 8, 9: the teaching chain. Proves G3, G4.
3. The second subject: proves G8. Then the screen. Then every other topic goes through, one at a time.

## What Nimish decides
- The bars in G3, G4 and G4a (9 in 10; 9 in 10; 1 in 10). They are proposals.
- Who marks the answer keys and reads the first two samples. DECIDED 30 Nov: Nimish himself, once per station. Nobody signs rows. Without a named person the workflow stops at station 11, as every version did.
- A spending limit per topic run, once the first estimate is in.
- Cambridge: station 5 leaves it empty until the school may use the official text.

## Not in this
K1 and K2. The child and class screens (they read the table once it is true). Scoring character (ADR 0119).

## Not known yet
The cost of one topic run. Whether `learning-objective` v5 and `skill-link` v2 pass their bars today: neither has a
recorded score on main. How often the checker passes a wrong row: this session's two AI readers disagreed on 1 link in 8, and `capability-link` v3 scored 0.645 against a bar of 0.70, so the checker's catch rate is the number to watch.
