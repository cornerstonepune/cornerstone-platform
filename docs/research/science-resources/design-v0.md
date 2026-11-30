# Science digital resources — system design v0 (2026-11-30, coordinator synthesis)

Status: DRAFT for Nimish. Nothing decided; no ADR yet. Sources: concept-note.md, landscape-*.md, toolchain-*.md, learning-map-*.md in this folder.

## The one-line idea
An educator types one topic. The system expands it into a learning map, proposes which nodes deserve an interactive scene and what each scene must let a child notice, the educator approves section by section, and only then do builders render scenes from a strict spec. The model writes maps, words and specs; code renders scenes; a human approves every gate. Same shape as this repo's "the bank proposes, a person decides".

## Why this shape (bad news first)
- Nobody ships "topic → verified science simulation" for ages 8–16 (Praxos is 20 hand-built missions; Learn Your Way, Aila, MagicSchool emit text/quizzes; Genie worlds last 60 s). The gap is real, so no library does this for us.
- The evidence says 3D fidelity does not teach; the predict-before-trial step and real cause→effect do (Makransky 2019; Bumbacher 2015; Smetana & Bell 2012). So the expensive part (3D) is the least important part. Design around "what the child predicts and notices", render 3D only where structure/space IS the concept (flower parts, Earth–Moon shadows, mass→sphere).
- LLMs extract sub-concepts reliably but get prerequisite DIRECTION wrong (Graphusion 2.37/3 on relations). So the map step must be grounded in a real teaching sequence and always approved.
- "anatomy" (wheresryan22/anatomy, MIT) is an isometric cut-away illustrator, not an anatomy library; "motion" is Claude Motion, closed and plan-gated. Neither is a pipeline.

## The pipeline (6 gates, each a stored, approvable JSON section — Aila's pattern)
0. INPUT: topic + grade band + what the educator already teaches (optional: the concept-map image from the note).
1. ANCHOR (retrieval, no generation): find the topic in seeded curriculum rows — NCERT/NCF learning outcomes (hand-extracted seeds), Oak Curriculum API units with prior-knowledge, Learning Commons/NGSS DCIs. Educator picks the anchor. Grounds everything after.
2. MAP (model proposes, typed edges only): nodes = concepts; edges = depends-on | part-of | crosses-to(CCC lens: systems, energy&matter, patterns, cause/effect, scale, structure/function, stability/change). Expansion ceiling = Harlen's Big Ideas. Each node: SOLO difficulty → Easy/Medium/Hard/Advance; misconceptions picked from a seeded reviewed list (never invented); 2–3 student-askable questions; one "what you should notice" line. Educator edits/approves the map. Flower → pollination → ecosystem → conservation → political ecology is a path of crosses-to edges.
3. RESOURCE PLAN: for each approved node, choose a resource KIND from a fixed menu: 3D-explore (hotspots, dissect, compare variants), simulation (sliders → consequence), cut-away illustration (anatomy skill), embedded open sim (PhET/Falstad/Mol* iframe), story/timeline (Arts&Culture style), paper task. Each resource gets: predict prompt (POE), explore affordances, revise/game mode, zoom-out link to a neighbour node, toolbox items, variants to compare. Educator approves. 5E placement: resources are Explore, not Explain.
4. SCENE SPEC (model writes JSON, schema-validated): parts with ids, labels, functions, variants (lotus/hibiscus/pumpkin m/f), camera presets, hotspots → node ids, interactions (slider mass → formula → shape), environment (background, ambient sound), text budget per popup, disclaimer flags ("not to scale"). Asset list: curated-first (Smithsonian CC0 API, NASA 3D, poly.pizza, NIH 3D), generated-second (TRELLIS.2 MIT self-host or Meshy/Tripo ~$0.5/model) with a mandatory human eyeball on organics. No raw numbers from the model: physics (gravity arrows, orbit timing, eclipse geometry) is code with seeded constants.
5. BUILD (builder subagents, like loop tickets): one fixed component kit in react-three-fiber + drei + rapier renders any valid spec; builders fill specs, never free-code scenes. Tests: spec validates; every hotspot resolves to a node; every variant loads; every predict prompt precedes its interaction; token/style guard. anatomy skill for cut-aways; GSAP for in-page motion; H5P/xAPI wrapper later if an LMS needs it.
6. REVIEW + PUBLISH: educator plays it; a reviewer subagent checks spec↔scene↔map; then it becomes an `activity`-like row linked to topic/skill rows in this platform (subject code SCI), so S32–S37 curriculum screens list it like any activity.

## Where it lives in this platform
subject(SCI) → topic → skill/learning_objective already exist. Add: concept_node, concept_edge (typed), resource_plan, scene_spec (versioned, approval state per section), asset (licence, source url, human-checked flag). All seeded rows, no structure in code (CLAUDE.md). Prompts are seeded prompt versions scored by `engine eval` before active.

## Build order proposal (vertical slices Nimish can click)
M-A: Map step only, for "Parts of a flower" and "Earth and Moon": anchor → typed map → approval page. Proves grounding + approval UX. No 3D.
M-B: Resource plan + one 3D-explore scene from spec (flower: hotspots, 4 variants, dissect, revise game, zoom-out stub). Proves the component kit + asset path.
M-C: One simulation from spec (mass→sphere with vector arrows; Sun–Earth–Moon with time slider, tidal lock, eclipse presets). Proves "code computes, model words".
M-D: Cross-links live (flower → ecosystem scene with toolbox), story/timeline kind, publish into curriculum screens.

## Open questions for Nimish
1. Delivery: inside this platform (educator + child screens) or a separate public site? Affects auth, PII rules, and whether children log in.
2. Who approves: one science educator per topic, or a council like the SchoolOS one?
3. Budget per scene: generated assets cost ~$0.5 each but human checking costs hours; is a curated-only first year acceptable?
4. Is the school's truth order NCERT/NCF (then seeds must be hand-extracted from PDFs) or may Oak/NGSS structure lead with NCERT mapped on top?

## Addendum, 30 Nov 2026 — route chosen
Nimish chose to build one example first and derive the workflow from it (ADR 0118). The Sun–Earth–Moon resource is built
spec-first in `prototypes/sun-earth-moon/` (README there). The pipeline above stays a hypothesis until two prototypes exist.
