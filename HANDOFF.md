# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (flower prototype started; context hook fired at once) · **By:** side session (Fable 5.1) · **Branch:** plan/science-resources (no PR)
**Milestone:** none in PROJECT.md yet. M7 (profile groups) UNCHANGED on plan/profile-tickets, PR #956 (its HANDOFF: commit 5eb35440c).
Two threads live on this branch: science resources (ADR 0118) and the My Day navigation assessment (08296a96d).

## State — science resources (ADR 0118)
- Done: prototypes/sun-earth-moon/ (README there): 19/19 tests, tsc clean, browser walk-through. Launch "sun-earth-moon", port 5179.
- Started: prototypes/flower/ ("Explore a Flower", concept note Example Topic 1 Resource 1). Vite react-ts scaffold, deps installed
  (three, @react-three/fiber, drei, vitest), tokens.css/styles.css/main.tsx copied from the first prototype. Written, UNTESTED:
  src/spec/types.ts (FlowerSpec: variants with whorls/stamens/pistil/absent, parts vocabulary with partOf groups, predictions
  with answer|resolver 'all-have-both'|'most-petals', revise {parts,rounds,seconds}, exaggerations, wordBudget, palette, zoomOut stub)
  and src/geometry/flower.ts (pure: layout(variant, explode) → placements; presentParts; countOf; petalCount). No spec JSON,
  validator, tests, scene, App or README yet. .claude/launch.json has no "flower" entry yet (planned port 5180).
- BLOCKED: the loop's context hook (.loop.json context_budget 150000) fired after ~10 tool calls. In the desktop-app session the
  system prompt alone (MCP tool schemas) is ~140k tokens, so every session in that environment is over budget almost at once.
  Needs Nimish/coordinator: raise context_budget, run the build from a lean CLI session, or say to carry on past the hook.

## State — My Day navigation (docs/loop/notes/my-day-navigation-2026-11-30.md)
- Rows open an in-place preview that draws nothing when the activity has no words; nothing links to /period/[id]. Note has
  4 causes, a proposed shape, 4 draft tickets. NOT reproduced live (site redirects to console.cornerstoneschool.in sign-in).

## Next step
1. Flower: unblock the context budget, then continue in prototypes/flower/: spec JSON (6 variants: hibiscus, lotus, bougainvillea,
   pumpkin male, pumpkin female, neelakurinji), validate.ts + tests, geometry tests, scene/Flower.tsx, App.tsx + evidence.ts
   (copy of the first prototype's, adapted; revise game 10 s rounds scored in code), README, launch.json entry, browser check.
2. Navigation: Nimish yes/no on the note's shape → ADR 0120, CP-69 spec update, redraw S2/S3/S6, then loop-ticket T-a..T-d.
3. M7: CI green on #956 → merge → close #954.

## Needs Nimish
- Decision on the context budget (above). Play the first science prototype; an educator judges it. Yes/no on the navigation shape.

## Don't repeat
- Don't re-run the science research threads. Don't move prototypes/ into apps/web without ADR + wireframes.
- ADR 0118 is science, 0119 is the learning map (origin/plan/learning-map); next free ADR: 0120. The loop hook blocks a Bash command whose text quotes the approval command.
- Don't touch plan/k1-pilot-offers. Use database pg_profile on 54329 for M7 tests.
