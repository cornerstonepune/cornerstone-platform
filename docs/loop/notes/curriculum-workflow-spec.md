# The curriculum workflow — spec and goal (for Nimish's yes)

30 Nov 2026 · ADR 0119 · approved by Nimish on 30 Nov 2026, goal and bars as written. After his yes it becomes a PROJECT.md
milestone and tickets.

## What it is
One workflow. **In:** a grade and a subject, a topic, or one objective. **Out:** that topic's rows of the one table, as
proposals a person signs. The same stations run in the same order every time, so the wording and the shape are the same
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
| 11 | Sign | A person approves, edits or rejects each row; an edit becomes an answer-key case | the proposal queue | exists |
| 12 | Publish | Signed rows appear in the one table; old rows retire with a pointer | code | to build |

A station that is a skill is one instruction with a fixed output form, an answer key (gold), planted bad answers its
validator must catch, and a pass mark. It runs only while its current version has a recorded passing score. This harness
exists (`engine skill eval`, `supabase/seed/skills/`, `skill_bar.*`).

## Rules
1. No row reaches the one table except through a station and a person's signature. A guard in the database refuses the rest.
2. Every row says which station and version made it and who signed it.
3. A run is priced before it is made (`--estimate` exists), and never repeats work already proposed.
4. The same input run twice gives the same structure; where the words differ, the checks still pass.
5. A change to an instruction is a new version, scored before it is switched on. The old version's rows stay marked.
6. Children's names never enter any station.

## The interface
- **First:** one command, `engine curriculum build --grade G3 --subject NUM --topic "Addition and subtraction"`, and the
  existing proposals page for signing.
- **Then:** a screen, "Build a topic": choose grade, subject and topic; watch the stations; sign row by row; publish. It
  needs its wireframe approved first.

## The goal (each line passes or fails)
- G1 Every skill station has a recorded passing score for its current version; a station without one refuses to run.
- G2 `build` for Grade 3 maths, addition and subtraction, fills every column of the one table for every step, or names the gap.
- G3 Run twice, it gives the same objectives, skills and links for at least 9 rows in 10.
- G4 An educator accepts at least 8 rows in 10 without editing, on a topic the answer keys did not contain.
- G5 The checks find nothing: no objective with two homes, no repeated step, no question set without an objective.
- G6 An unsigned or hand-made row is refused by the database, proved by a test that tries.
- G7 All 1,862 confirmed answers still count after the topic is published.
- G8 A second topic in another subject (Grade 2 Hindi, akshara and matra) runs with no code change, only seeded rows.

## Order of building
1. Stations 1, 3, 4, 10, 11, 12 on the one maths topic: the spine, end to end. Proves G1, G2, G5, G6, G7.
2. Stations 5, 6, 7, 8, 9: the teaching chain. Proves G3, G4.
3. The second subject: proves G8. Then the screen. Then every other topic goes through, one at a time.

## What Nimish decides
- The bars in G3 and G4 (9 in 10; 8 in 10). They are proposals.
- Who signs maths, and who marks the answer keys. DECIDED 30 Nov: Nimish himself, to start. Without a named person the workflow stops at station 11, as every version did.
- A spending limit per topic run, once the first estimate is in.
- Cambridge: station 5 leaves it empty until the school may use the official text.

## Not in this
K1 and K2. The child and class screens (they read the table once it is true). Scoring character (ADR 0119).

## Not known yet
The cost of one topic run. Whether `learning-objective` v5 and `skill-link` v2 pass their bars today: neither has a
recorded score on main. How long an educator needs to sign one topic.
