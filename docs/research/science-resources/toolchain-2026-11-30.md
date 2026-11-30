# Toolchain: topic → interactive 3D/animated science lesson (research subagent, 2026-11-30)

[fetched] = GitHub/official page read; otherwise search snippets; [unverified] = memory/secondary only.

## 1. Claude Code / agent skills
- "anatomy" = wheresryan22/anatomy [fetched] https://github.com/wheresryan22/anatomy — 29.8k stars, MIT. NOT human anatomy: turns a one-line technical concept into an interactive isometric illustration of a machine/system (shaded SVG, optional WebGL, beta "true 3D" turning parts via its own kit/turn.mjs, not three.js). Outputs standalone HTML, SVG, or React/Next components. `npx skills add wheresryan22/anatomy`. Good for diagram-style cut-aways (cell, flower cross-section, circuit); not a 3D model pipeline.
- "motion" = Claude Motion (Anthropic product, not a skill). Beta since 8 Oct 2026, Team/Enterprise only. Claude writes animation code (no video model), editable in-app, exports MP4. Not callable from a pipeline; closed. Vercel MCP exposes import-claude-motion-from-url. Claude Design left beta Oct 2026.
- anthropics/skills — Apache-2.0; no 3D/animation skill.
- freshtechbro/claudedesignskills [fetched] https://github.com/freshtechbro/claudedesignskills — 1.5k stars, MIT. Bundles threejs-webgl, react-three-fiber, babylonjs-engine, gsap-scrolltrigger, motion-framer, blender-web-pipeline, lottie-animations, rive-interactive. Best single pack for this stack.
- remotion-dev/skills — official Remotion skill, MIT.
- Yusuke710/manim-skill (~112 stars; licence unconfirmed); HarleyCoops/Math-To-Manim.
- ahujasid/blender-mcp — MIT, 17k–34k stars (sources disagree); needs a running Blender; heavy for a web pipeline.
- Not found: p5 or Spline skills of note.

## 2. Programmatic 3D scene stacks
- three.js + react-three-fiber + drei + react-three-rapier (MIT, pmndrs) — declarative JSX scene graph, most LLM-trained target; drei gives cameras/controls/labels (<Html>), rapier gives physics. Deliverable ~150–300 KB gz. RECOMMENDED.
- Google Three-Live [fetched] https://github.com/google/three-live — 535 stars, Apache-2.0, Developer Preview (3 Nov 2026). Compiles AI-written three.js in a sandboxed Rust VM to static GLB/USDZ (KHR_interactivity); viewer <39 KB gz. Built for "untrusted agent code → safe asset". Young.
- ThreeJSON (forum alpha, JSON → Object3D, JSON-Patch edits) — too early.
- Babylon.js Apache-2.0, ~1 MB+, fewer LLM examples. PlayCanvas editor is SaaS. A-Frame MIT, volunteer-maintained. Needle Engine paid. Spline closed SaaS. Unity WebGL 10–30 MB bundles, Muse retired Oct 2025 — wrong tool.

## 3. Text/image-to-3D generation
- Meshy https://docs.meshy.ai/api/pricing — ≈$0.60/textured model on Pro; commercial rights on paid plans.
- Tripo — ≈$0.40–0.50/model via API; free tier outputs CC-BY only [unverified table].
- Hunyuan3D-2.1 [fetched] https://github.com/Tencent-Hunyuan/Hunyuan3D-2 — 15.6k stars, open weights, Tencent NON-COMMERCIAL licence. Hunyuan3D 3.0 hosted only (fal.ai $0.375/gen).
- Microsoft TRELLIS / TRELLIS.2 (4B) https://github.com/microsoft/TRELLIS — MIT, best open image→3D; self-host GPU or NVIDIA NIM.
- Rodin/Hyper3D — API on Business ~$99–120/mo; strongest on organic detail. Sloyd template props. Luma Genie sunset 1 Jan 2026. Stability SF3D low fidelity. Zero123++ research-grade.
- Organic quality: no botanical benchmark. Thin petals/stamens are the known failure mode for all. Plan a human check + retopo, or prefer curated assets for flower anatomy.

## 4. Open asset sources
- Smithsonian 3D — CC0; Open Access API + 3D API https://3d-api.si.edu/api-docs (alpha); Voyager viewer open source. Agent-pullable.
- Poly Haven https://github.com/Poly-Haven/Public-API — CC0, free API; textures/HDRIs/props, not science models.
- poly.pizza (Google Poly archive) — ~7–10k CC0/CC-BY low-poly models, REST API.
- NASA 3D Resources https://github.com/nasa/NASA-3D-Resources — ~378 models, free, GitHub mirror. NIH 3D https://3d.nih.gov — glb/stl, per-model licences. MorphoSource https://github.com/MorphoSource/morphosource-api — REST, account + per-media agreement.
- Sketchfab — Epic moved to Fab; CC models not migrated; API shutdown status unverified. Don't build on it.
- Kenney, Quaternius — CC0 low-poly zips. BioDigital, Visible Body, Mozaik3D — closed.

## 5. Browser simulation/physics
- Rapier Apache-2.0 (WASM). cannon-es, matter.js MIT [unverified].
- PhET https://github.com/phetsims — code MIT/GPLv3; sims CC-BY-4.0 for releases before 29 Mar 2026, later releases under a new page; iframe embed officially supported; commercial redistribution needs a separate licence. Embed, don't fork.
- Falstad CircuitJS1 GPLv2, iframe-embeddable. Mol* MIT; 3Dmol.js BSD-3; NGL MIT. Stellarium Web Engine AGPL (iframe only). NASA Eyes closed. Algodoo, oPhysics closed.

## 6. Animation/explainers
- Manim CE MIT, renders video, not interactive; AI-to-Manim projects all experimental. Remotion free ≤3 people, $100/mo ≥4. Motion Canvas MIT. Theatre.js stale. GSAP 100% free since Apr 2025. Lottie MIT.

## 7. Existing "topic → interactive 3D lesson" products
- Praxos Learning — 20 fixed WebGL ecosystem missions, no AI generation.
- Google Learn Your Way — regenerates textbook text into mind maps/slides/audio; text/2D only.
- Videdu, Atlas3D, Praxio — Product Hunt launches, unproven. Roblox Cube 3D — research-only licence. Genie 3 — no export. Omniverse — not a lesson generator. Unity Muse retired.
- Nobody ships reliable topic→3D lesson generation; the gap is real.

## Top-3 recommended stack
1. Scene layer: react-three-fiber + drei + react-three-rapier, rendered from a strict JSON lesson spec (parts, labels, steps, interactions) by a fixed component kit. MIT, smallest deliverable, richest LLM prior, physics included; JSON spec = testable, diffable, keeps builders from freelancing. Watch Three-Live for sandbox/AR export.
2. Assets: curated-first, generated-second. Smithsonian 3D, poly.pizza, Poly Haven pullable; TRELLIS.2 (MIT) or Meshy/Tripo (~$0.40–0.60/model) only for gaps, with a mandatory human eyeball on organics. Avoid Hunyuan self-host and Sketchfab.
3. Explainer/2D layer: wheresryan22/anatomy for isometric cut-aways + GSAP for in-page animation; embed PhET/Falstad/Mol* by iframe for real simulations. Skip Manim/Remotion/Claude Motion in the pipeline: video is non-interactive, Motion is closed and plan-gated.

Risks: Hunyuan territory exclusions and Sketchfab API shutdown unconfirmed; PhET post-March-2026 licence needs reading before embedding new sims.
