# 0118 — Science digital resources: build one representation first, spec-first, then derive the workflow

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026: "go ahead and build one in this session itself; also feel free
to not use the whole loop harness").
Goal: none — a prototype outside the loop (decision 1): its own check is `cd prototypes/sun-earth-moon && npm test` (19 passing
this session) and a browser walk-through of predict → explore → explain → summary → educator view; a goal file comes with the
ADR that moves it into the platform.

## Context
The concept note (docs/research/science-resources/concept-note.md) asks for interconnected 3D/simulation resources, not
stand-alone animations. Research (docs/research/science-resources/) found: nobody ships topic→verified science simulation
for ages 8–16; the evidence says predict-before-trial teaches and 3D fidelity alone does not; LLMs get prerequisite
direction wrong. The coordinator drafted a 6-gate pipeline (design-v0.md). Nimish asked, rightly, why design a pipeline
nobody has run: build one of the note's two examples first, tune it, then reverse-engineer the workflow from it.

## Decision
1. **Prototype first.** One resource at a time, outside the loop harness and outside `apps/web`, in `prototypes/<name>/`.
   First: the note's "Light and shadow in space" (Sun–Earth–Moon), because it is spheres and real physics, so it tests the
   hardest claim (code computes) with no 3D-asset risk. Second: "Parts of a flower", which tests the asset path.
2. **Spec-first, so the prototype is already the general thing.** The scene is a data file (`SceneSpec`); one renderer draws
   any valid spec; a validator says whether a spec is usable. The workflow, when it comes, will produce specs, not scenes.
3. **Four invariants hold even in a prototype:** a model writes words and specs, code computes every number (orbits,
   preset days, the answer a child is checked against); the child predicts before the scene moves; evidence is append-only;
   what is not to scale is declared in the spec and shown.
4. **Quality is measured, not admired.** In order: zero scientific errors (educator-judged, hard gate); a guess that
   changed (counted from evidence rows); questions the children ask afterwards (counted by the educator); the educator
   would use it tomorrow (yes/no); runs on the school's devices. Thresholds set with the educator after a trial of 10–15
   children, not before.
5. **The 6-gate pipeline in design-v0.md is a hypothesis, not a plan.** It is revised only from what the prototypes teach.

## Consequences
- `prototypes/` is exempt from the loop's frontend gates (wireframes, raw-style checks scope to `apps/web`); it must not
  grow into product code. Moving a resource into the platform is a later ADR with wireframes and tickets.
- Design tokens still apply: `prototypes/sun-earth-moon/src/tokens.css` is a copy of the global kit; scene art colours
  live in the spec as data.
- Next: a science educator plays it and judges correctness; the flower prototype; then rewrite design-v0 from both.
