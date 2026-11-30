# Light and shadow in space — the first science resource, built spec-first

One of the two examples in the concept note (docs/research/science-resources/concept-note.md), built end to end in one
session to learn what the "topic → interactive resource" workflow must contain before that workflow is designed
(ADR 0118). It is a prototype: not in `apps/web`, not behind sign-in, nothing stored beyond this browser.

## Run

```bash
npm install && npm run dev      # http://localhost:5179
npm test                        # 19 tests: the maths and the spec validator
```

## What it proves

- **A scene is data.** `src/spec/sun-earth-moon.json` says everything: bodies and orbits, the hotspot words, the presets,
  the three predictions, the notice prompts, what is exaggerated and why, the word budgets. `src/scene/Scene.tsx` draws
  any spec of that shape (`src/spec/types.ts`). A model may write a spec; `src/spec/validate.ts` decides if it is usable
  (hotspots must ask questions, popups stay inside the word budget, every prediction has exactly one source of truth…).
- **Code computes every number.** `src/physics/orbit.ts` solves Kepler's equation; `src/physics/scene.ts` places the
  bodies, keeps the Moon's face towards Earth, and *finds* the day of each preset (new moon, solar eclipse, equinox…) by
  searching the year, never by a typed-in date. The answer to "how often does the Moon's shadow touch the Earth" is
  computed from the spec (`eclipsesPerYear`), so changing the Moon's tilt changes the answer the child is checked against.
- **Predict before explore.** The sky does not move until the child locks three guesses. Then explore (time slider, play,
  four cameras, six presets, hotspots), then explain (what did you see, one line), then a table of guessed / saw / happens.
- **Evidence is append-only.** Every guess and observation is a row (`src/evidence.ts`, localStorage here; `evidence_event`
  in the platform). The educator view counts, in code, how many wrong guesses became right observations.
- **Not to scale, said out loud.** The spec lists each exaggeration (oval orbit, Moon tilt 25° not 5°, sizes) and the page
  shows them.

## What is not here

3D assets (this scene needs none: spheres), sound, the zoom-out link to a neighbouring resource, a child identity,
persistence to the platform, the flower example, any pipeline that writes specs. Those are what ADR 0118 says to learn next.

## Map

| Layer | File | Tested by |
|---|---|---|
| spec | `src/spec/sun-earth-moon.json`, `types.ts` | `validate.test.ts` |
| maths | `src/physics/orbit.ts`, `scene.ts` | `orbit.test.ts` |
| scene | `src/scene/Scene.tsx` | looked at in the browser (screenshots in the session) |
| lesson flow + evidence | `src/App.tsx`, `src/evidence.ts` | walked through in the browser |
| chrome | `src/styles.css` on `src/tokens.css` (copy of the global kit) | — |
