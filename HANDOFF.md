# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (science prototype built; context full) · **By:** coordinator (Fable 5.1) · **Branch:** plan/science-resources (no PR)
**Milestone:** none in PROJECT.md yet. M7 (profile groups) UNCHANGED on plan/profile-tickets, PR #956 (its HANDOFF: commit 5eb35440c).
Two threads live on this branch: science resources (this session) and the My Day navigation assessment (earlier session, 08296a96d).

## State — science resources (ADR 0118)
- Research: docs/research/science-resources/ (concept note, three reports, design-v0 + addendum). Route: prototype first.
- Built: prototypes/sun-earth-moon/ (README there) — Vite + react-three-fiber, spec-first: src/spec/*.json|types.ts|validate.ts,
  pure maths src/physics/orbit.ts|scene.ts, renderer src/scene/Scene.tsx, lesson flow + append-only evidence src/App.tsx|evidence.ts.
- Proven: `npm test` 19/19; tsc clean; browser walk-through predict → explore (presets, 4 cameras, hotspot, play) → explain →
  summary → educator view (code counted "wrong guess → right observation: 1"). Launch: .claude/launch.json "sun-earth-moon", port 5179.
- Not verified: no science educator has judged correctness; no child has used it; phone layout not checked on a real phone.

## State — My Day navigation (docs/loop/notes/my-day-navigation-2026-11-30.md)
- Nimish reported My Day lesson cards and Timetable periods click dead / flat list / no rubric. Root cause: rows open an in-place
  preview (`?open=lesson:`) that draws nothing when the activity has no words; nothing links to `/period/[id]`, the only page
  with the marking grid. Note has 4 causes, a proposed shape, 4 draft tickets. NOT reproduced live (site now redirects to
  console.cornerstoneschool.in sign-in).

## Next step
1. Science: Nimish runs the prototype (`cd prototypes/sun-earth-moon && npm install && npm run dev`); an educator plays it;
   write every wrong fact and "I wanted to…" into docs/research/science-resources/trial-notes.md. Tune; then the flower prototype.
2. Navigation: Nimish says yes/no to the note's shape → ADR 0120 (lesson navigation: one door, one page), CP-69 spec update,
   redraw S2/S3/S6 wireframes for his approval, then loop-ticket T-a..T-d. Reproduce live first, signed in, phone width too.
3. M7: CI green on #956 → merge → close #954.

## Needs Nimish
- Play the science prototype and get an educator to judge it. Yes/no on the navigation shape. Sign-in for live reproduction.

## Don't repeat
- Don't re-run the science research threads; read the reports. Don't move prototypes/ into apps/web without ADR + wireframes.
- ADR 0118 is science, 0119 is the learning map (origin/plan/learning-map); next free ADR: 0120. The loop hook blocks a Bash command whose text quotes the approval command.
- Don't touch plan/k1-pilot-offers. Use database pg_profile on 54329 for M7 tests.
