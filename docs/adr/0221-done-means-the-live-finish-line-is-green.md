# 0221. Done means the feature's live finish line is green

Date: 2026-12-13 · Status: accepted (Nimish, 13 Dec 2026, thread "Set live finish-line checks for curriculum")

Goal: none — the proof is the live bar itself: `bin/prod-bar` line 15, run nightly by .github/workflows/prod-bar.yml

## Context
Work kept being reported as tested and then turned out to have gaps: "done" meant the code passed its tests, not that the
live data was complete. Maths G1-G4 was called live while, on 13 Dec, 0 of 84 units were signed and 20 of 386 objectives had
enough questions.

## Decision
1. Each feature has a finish line: pass/fail rules read on the LIVE database, counts and codes only, in a SQL file beside
   `bin/prod-bar` (curriculum: `bin/prod-bar-curriculum.sql`, bar line 15). A rule passes only at 0 failing out of more than 0.
2. The nightly `production bar` workflow runs every finish line on live and prints each rule red or green.
3. The rules are checked by a reviewer who did not write them (a fresh-context review of the SQL against the live schema),
   and changing a rule to make it pass needs the same review.
4. No thread reports a feature done while any of its rules is red. It reports the red rules with their counts instead.

## Consequences
- A green test suite is no longer enough to say "done"; the morning bar is the answer.
- Rules that cannot be checked by machine yet (for example a question's level everywhere, until each objective states its
  number limits) stay red and say why, rather than being left out.
- Fixing the data is separate work that follows the checks; live writes still need Nimish's OK.

## Amendment, 13 Dec 2026
Nimish: the platform is not in real use until after the Wednesday 16 Dec demo; checks should judge architecture, structure,
linkages and logical consistency. So the curriculum finish line splits into line 15 "Curriculum structure on live" (the
data is whole and consistent: units, Cambridge links, lessons, questions, tags, levels) and line 16 "Curriculum in use"
(waits on people: units signed). Assessed answers stay an info row. "Done" is judged on line 15.
