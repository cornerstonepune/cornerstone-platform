# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (ADR 0123 recorded; real-asset flower prototype briefed, awaiting Nimish) · **By:** coordinator (Fable 5.1), after the flower side session · **Branch:** plan/science-resources (no PR)
**Milestone:** none in PROJECT.md yet. M7 (profile groups): PR #956 must NOT be merged as it is (see "State — M7").
Two threads live on this branch: science resources (ADR 0118) and the My Day navigation assessment (08296a96d).

## State — science resources (ADR 0118)
- MOVED 30 Nov (Nimish: "create it"): both prototypes now live in https://github.com/cornerstonepune/cornerstone-science
  (local ~/cornerstone/cornerstone-science, history kept via git subtree split). prototypes/ and the two launch entries are
  deleted from this branch; docs/research/science-resources/README.md points across. ADR 0118's `prototypes/<name>/` now
  means that repo: recorded as ADR 0123. Next prototype: the real-asset path (one glTF flower with named parts + a marked photo), proposed as a session card in the science repo.
- Done there: sun-earth-moon/ 19/19 tests, tsc clean, browser walk-through (port 5179).
- Done there: flower/ ("Explore a flower", concept note Topic 1 Resource 1; README there lists 11 things it taught about the
  spec format). Spec-first like the first: src/spec/flower.json|types.ts|resolve.ts|validate.ts, pure procedural geometry
  src/geometry/flower.ts (no three.js), renderer src/scene/Flower.tsx, lesson flow + revise game + append-only evidence
  src/App.tsx|evidence.ts (copied from the first prototype, not shared). 6 flowers, hover/click popups, open-it-up slider,
  10 s click game scored by code, educator view (wrong→right count, most-missed part). Zoom-out button is a disabled stub.
- Proven: `npm test` 21/21; tsc clean; oxlint clean; browser walk-through of every stage with screenshots (session 2026-11-30).
  Runs on port 5180 from the science repo.
- Not verified: no science educator has judged the botany; no child has used it; phone layout; the curated-3D-asset path.
- Nimish 30 Nov: the procedural art looks "blah"; wants real photos / real 3D models. Checked his four repos: wheresryan22/anatomy
  (MIT isometric SVG explainers of machines, no biology assets; fit for 2D cut-aways only), remotion + motion-graphics skill
  (rendered video, not interactive), codebase-to-course (codebase→HTML course, no 3D). Next prototype = real-asset path:
  one glTF flower with named clickable parts + a photo with the part marked (toolchain report: curated first, generated second).
- Context-budget note: in a desktop-app session the system prompt alone is ~140k tokens, so .loop.json context_budget 150000
  fires almost at once; Nimish said "carry on" for this build. Decide: raise the budget, or build prototypes from a lean CLI session.

## State — My Day navigation (docs/loop/notes/my-day-navigation-2026-11-30.md)
- Rows open an in-place preview that draws nothing when the activity has no words; nothing links to /period/[id]. Note has
  4 causes, a proposed shape, 4 draft tickets. NOT reproduced live (site redirects to console.cornerstoneschool.in sign-in).

## State — M7 (checked 30 Nov against origin/main)
- #958 (merged 26 Nov, at Nimish's word) put 244 approved skill groups + 399 objective→skill links live and says it
  supersedes #954 and #956. #954 closed 30 Nov. #956 is open, conflicts with main (HANDOFF.md), and carries a SECOND
  ADR 0117 (profile-groups-short-route; main's 0117 is k1-offer-only-groups). This branch contains #956's commits too.
- Still not on main: any reader of `objective_profile_group` (only checks/rules.json names the table), so a child's report
  does not use the approved groups (old G7.2); `engine curriculum profile-check` (old G7.3); tests/profile_rows.py.

## Tests
- Flower (30 Nov 08:40): `cd prototypes/flower && npm test` 21/21, tsc clean, oxlint clean, browser walk-through. CI on #956 not re-run.

## Next step
1. Science: Nimish runs both prototypes (`cd prototypes/<name> && npm install && npm run dev`); an educator plays them; wrong
   facts and "I wanted to…" go in docs/research/science-resources/trial-notes.md. Then derive the workflow from the two READMEs'
   lesson lists (ADR 0118 says this is the point): geometry kinds, vocabulary+variants, validator rules, evidence kinds.
2. Navigation: Nimish yes/no on the note's shape → ADR 0120, CP-69 spec update, redraw S2/S3/S6, then loop-ticket T-a..T-d.
3. M7: on Nimish's yes → one `loop plan` job: rebuild #956 on main with the short-route ADR renumbered 0121, M7 goals cut to
   the two left (reports read the view; profile-check), then one ticket. On his no → close #956, drop M7 from the plan.

## Needs Nimish
- Play both science prototypes; an educator judges them. Context budget: raise .loop.json context_budget or build from a lean CLI session. Yes/no on the navigation shape.
- M7: should children's reports use the skill groups approved on 26 Nov (one ticket), or is the live data enough for now?

## Don't repeat
- ADR 0122 (Nimish, 30 Nov; corrected same day): the borrowed-skills exercise is NOT science. It tunes the curriculum workflow's
  stations (ADR 0119, supabase/seed/skills/) for the Grades 1–4 base; a new SKILL.md version is kept only if `engine skill eval`
  passes every bar. Never edit gold, planted-bad, smoke, contract or bars. Estimate: 6 stations scoreable (~₹888 a pass); 5 have
  no held cases (behaviour, materials, question, rubric, topic). Goal proposed to Nimish; no eval run, nothing tuned yet.
  Run it on its own branch off main in a worktree, not on this branch. #956: the learning-map handoff says close it; left open.
- READ FIRST for any Grades 1–4 map work: docs/loop/notes/g1-g4-consolidation-brief.md (goal, live counts of 30 Nov, the faults,
  database changes, six locks, stages, loop parameters). Live counts come from Supabase project cornerstone-cloud (read-only SQL).
  Never tell Nimish a count is unknown before querying it.
- Don't re-run the science research threads. Don't move prototypes/ into apps/web without ADR + wireframes.
- ADR 0118 is science, 0119 is the learning map (origin/plan/learning-map), 0120 navigation, 0121 the renumbered short route, 0122 borrowed skills, 0123 the repo move; next free: 0124. The loop hook blocks a Bash command whose text quotes the approval command.
- Don't touch plan/k1-pilot-offers. Use database pg_profile on 54329 for M7 tests.
