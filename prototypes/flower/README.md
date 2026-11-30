# Explore a flower — the second science resource, built spec-first

Example Topic 1, Resource 1 of the concept note (docs/research/science-resources/concept-note.md), built the way the first
prototype (`../sun-earth-moon`, ADR 0118) was: the resource is a data file, one renderer draws it, a validator judges it,
code computes every number. A prototype: not in `apps/web`, not behind sign-in, nothing stored beyond this browser.

## Run

```bash
npm install && npm run dev      # http://localhost:5180
npm test                        # 21 tests: the geometry, the validator, the resolvers
```

## What it does

Six flowers in a drop-down (hibiscus, lotus, bougainvillea, pumpkin male, pumpkin female, neelakurinji), each drawn from
numbers in `src/spec/flower.json`. Turn and zoom. Hover a part for its name; click it for what it does, how many of it this
flower shows (counted by code) and two questions to look for. "Open it up" pulls the parts apart and makes the ovary
see-through so the ovules show. Two flowers lack a part: the page says "this flower has no stamen", never the scientific
word for that. A revise game names a part and the child has 10 seconds to click it; the clock, the judging and the score are
code. The lesson flow is the first prototype's: predict (three guesses, two of them resolved by code from the spec) → explore →
explain → a guessed / saw / is-so table → an educator view that counts, in code, wrong guesses that became right
observations and which part the child misses most in the game. "Zoom out · Explore the environment" is a disabled stub
whose label and note are spec data.

## What the flower taught about the spec format that the Sun–Earth–Moon did not

1. **A resource has a geometry kind.** The first spec described a system whose maths exists (Kepler); this one describes
   shapes. `FlowerSpec` carries shape parameters (counts, lengths, tilts, ring/column arrangement, ovary above or below) and
   `geometry/flower.ts` is a small procedural modeller. One universal renderer is not the goal; one renderer *per kind* is,
   and the workflow must pick the kind before a model writes the spec.
2. **Two tables and a join.** `parts` (what can be asked about) and `variants` (what each flower has) are separate, and the
   validator checks that everything a variant draws is in the vocabulary. The test that removes `ovule` from the vocabulary
   shows why: a model that invents a part id would otherwise draw an unclickable thing.
3. **Groups are a relation, not a mesh.** The child's words ("stamen", "pistil") name groups; the clickable meshes are the
   leaves (anther, filament, stigma, style, ovary, ovule). `partOf` in the vocabulary is what lets a click on the style count
   as "pistil" in the game.
4. **Deliberate redundancy is how a spec tells on itself.** `absent` repeats what the stamens/pistil blocks already say;
   the validator insists they agree, that no flower lacks both, and that nothing listed absent is drawn.
5. **Resolvers can range over the collection.** "Do all six have both parts?" and "which has the most petals?" are computed
   across variants, not inside one scene. A prediction whose options are the variants needs every variant as an option, and
   the validator checks it.
6. **Per-variant state.** Habitat wash, the absent line, the revise pool and the game all change with the drop-down; the game
   resets on a switch and every game row records which flower was showing.
7. **A third evidence kind with time in it.** `revise` rows carry the part asked, the part clicked (or "time up"), the
   milliseconds and a code verdict. The educator summary is worst-first (most-missed part). Evidence shape is per resource.
8. **Word-budget and question rules caught a real defect on the first draft:** a bract notice ended with a full stop. The
   validator earns its place before any model writes a spec.
9. **Exaggerations now include counts and shapes, not only scale** (14 anthers, not dozens; ovals, not real petals; one
   true bougainvillea flower, not three). The table is titled "simplified", not "not to scale".
10. **Links to neighbouring resources are data** (`zoomOut.label`, `zoomOut.note`), so the resource graph can be wired later
    without touching code.
11. **The game's overlay must not cover hotspots.** The first banner sat over the top of the flower and swallowed clicks on
    the style; it now sits at the bottom. A layout rule for every resource with a click game.

## What is not here

Curated or generated 3D assets: every flower here is procedural, so the asset path (a modelled hibiscus with named,
clickable parts) is still untested. Photos of real flowers with the part marked, a scientific-name line, habitat photos,
sound, the ecosystem resource behind the stub, a child identity, persistence to the platform, any pipeline that writes
specs. The lesson flow and evidence store are copied from the first prototype, not shared: `App.tsx` and `evidence.ts`
each start with a line saying so. Factoring them into a package both import is the next refactor, once a third prototype
shows what is really common. Not judged by a science educator; not used by a child; phone layout not checked on a phone.

## Map

| Layer | File | Tested by |
|---|---|---|
| spec | `src/spec/flower.json`, `types.ts` | `validate.test.ts` |
| answers and pools computed from the spec | `src/spec/resolve.ts` | `validate.test.ts` |
| validator | `src/spec/validate.ts` | `validate.test.ts` |
| geometry (pure, no three.js) | `src/geometry/flower.ts` | `flower.test.ts` |
| renderer | `src/scene/Flower.tsx` | looked at in the browser (screenshots in the session) |
| lesson flow, game, evidence | `src/App.tsx`, `src/evidence.ts` | walked through in the browser |
| chrome | `src/styles.css` on `src/tokens.css` (copy of the global kit) | — |
