# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 08:45 IST (M7 pull requests checked against main; flower still building in its own session) · **By:** coordinator (Fable 5.2) · **Branch:** plan/science-resources (no PR)
**Milestone:** none in PROJECT.md yet. M7 (profile groups): PR #956 must NOT be merged as it is (see "State — M7").
Two threads live on this branch: science resources (ADR 0118) and the My Day navigation assessment (08296a96d).

## State — science resources (ADR 0118)
- Done: prototypes/sun-earth-moon/ (README there): 19/19 tests, tsc clean, browser walk-through. Launch "sun-earth-moon", port 5179.
- Done: prototypes/flower/ ("Explore a flower", concept note Topic 1 Resource 1; README there lists 11 things it taught about the
  spec format). Spec-first like the first: src/spec/flower.json|types.ts|resolve.ts|validate.ts, pure procedural geometry
  src/geometry/flower.ts (no three.js), renderer src/scene/Flower.tsx, lesson flow + revise game + append-only evidence
  src/App.tsx|evidence.ts (copied from the first prototype, not shared). 6 flowers, hover/click popups, open-it-up slider,
  10 s click game scored by code, educator view (wrong→right count, most-missed part). Zoom-out button is a disabled stub.
- Proven: `npm test` 21/21; tsc clean; oxlint clean; browser walk-through of every stage with screenshots (session 2026-11-30).
  Launch: .claude/launch.json "flower", port 5180.
- Not verified: no science educator has judged the botany; no child has used it; phone layout; the curated-3D-asset path.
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
- None run this session (30 Nov 08:45): no code changed. Flower tests and CI on #956 not re-run.

## Next step
1. Flower: the side session continues in prototypes/flower/: spec JSON (6 variants: hibiscus, lotus, bougainvillea,
   pumpkin male, pumpkin female, neelakurinji), validate.ts + tests, geometry tests, scene/Flower.tsx, App.tsx + evidence.ts
   (copy of the first prototype's, adapted; revise game 10 s rounds scored in code), README, launch.json entry, browser check.
2. Navigation: Nimish yes/no on the note's shape → ADR 0120, CP-69 spec update, redraw S2/S3/S6, then loop-ticket T-a..T-d.
3. M7: on Nimish's yes → one `loop plan` job: rebuild #956 on main with the short-route ADR renumbered 0121, M7 goals cut to
   the two left (reports read the view; profile-check), then one ticket. On his no → close #956, drop M7 from the plan.

## Needs Nimish
- Play the first science prototype; an educator judges it. Yes/no on the navigation shape.
- M7: should children's reports use the skill groups approved on 26 Nov (one ticket), or is the live data enough for now?

## Don't repeat
- anything-to-course (github lowwwbank, MIT, a markdown prompt, 39 stars): read 30 Nov. Nimish wants it used. Coordinator's advice,
  awaiting his pick: adopt its lesson rules as spec fields + validator checks (confidence before reveal, cause-of-error feedback,
  +1d/+7d return, method-not-named task), ADR 0122; do NOT install it as a generator (prompts are seeded rows; code computes answers).
- Outside course-skill repos read 30 Nov (Nimish wants them put to use; his pick pending). Install none as a generator: prompts are
  seeded rows, code computes answers. anything-to-course (MIT): adopt its lesson rules as spec fields + validator checks, ADR 0122.
  lesson-builder (English courses, 0 stars, 4 outside services): nothing to take. skills-for-course-creators: only a link list for a
  paid product; its role-play skill sends learner chat to the vendor's server (not for children). It links the one strong source:
  GarethManning/education-agent-skills (1,051 stars, active, CC BY-SA = share-alike: use ideas, never paste its text into our prompts).
- Don't re-run the science research threads. Don't move prototypes/ into apps/web without ADR + wireframes.
- ADR 0118 is science, 0119 is the learning map (origin/plan/learning-map), 0120 navigation, 0121 the renumbered short route; next free: 0122. The loop hook blocks a Bash command whose text quotes the approval command.
- Don't touch plan/k1-pilot-offers. Use database pg_profile on 54329 for M7 tests.
