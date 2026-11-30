# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (science prototype built; context full) · **By:** coordinator (Fable 5.1) · **Branch:** plan/science-resources (no PR)
**Milestone:** none in PROJECT.md yet — science resources run prototype-first (ADR 0118). M7 (profile groups) UNCHANGED on
plan/profile-tickets, PR #956; see that branch's HANDOFF.md (commit 5eb35440c).

## State
- Research: docs/research/science-resources/ (concept note, three reports, design-v0 + addendum). Decision: ADR 0118.
- Built: prototypes/sun-earth-moon/ — Vite + react-three-fiber. Spec-first (src/spec/sun-earth-moon.json, types.ts,
  validate.ts), pure maths (src/physics/orbit.ts, scene.ts), renderer (src/scene/Scene.tsx), lesson flow + append-only
  evidence (src/App.tsx, evidence.ts), tokens copied from ~/.claude/design/reference/tokens.css. README explains.
- Proven: `npm test` 19/19; `npx tsc --noEmit` clean; browser walk-through of predict → explore (presets, 4 cameras,
  hotspot popup, play) → explain → summary → educator view (code counted "wrong guess → right observation: 1").
  Launch config: .claude/launch.json "sun-earth-moon" (port 5179).
- Not verified: a science educator has not judged correctness; no child has used it; mobile layout only screenshot-checked.

## Next step
1. Nimish opens it (`cd prototypes/sun-earth-moon && npm install && npm run dev`) and a science educator plays it; record
   every wrong fact and every "I wanted to…" in docs/research/science-resources/trial-notes.md.
2. Tune from that (spec words first, code second). Then the second prototype, "Parts of a flower" (tests 3D assets:
   curated-first, see toolchain report §3–4). Then rewrite design-v0.md from the two.
3. M7: unchanged — CI green on #956 → merge → close #954.

## Needs Nimish
- Play the prototype; get an educator to judge it. Answer design-v0 open questions when ready (delivery surface, approver).

## Don't repeat
- Don't re-run the research threads; read the saved reports. Don't move prototypes/ into apps/web without an ADR + wireframes.
- The loop hooks block a Bash command whose text contains the approval command phrase; don't quote it in heredocs.
- Next free ADR: 0119. Use database pg_profile on 54329 for M7 tests.
