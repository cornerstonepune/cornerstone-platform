# 0123 — Science prototypes live in their own repository (cornerstonepune/cornerstone-science)

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026, in the flower session: "Yes, create it", after asking for the
science work in a small separate repo so platform work is not disturbed).
Goal: none — a decision about where code lives; the prototypes keep their own checks (`npm test` in each folder of the
science repo: 19 + 21 passing on the day of the move). Its goal file arrives with the ADR that brings a resource into
the platform.

## Context
ADR 0118 chose prototype-first, in `prototypes/<name>/` here, outside the loop's frontend gates. Two prototypes later
(Sun–Earth–Moon, Flower) the folder carried two Vite apps, two launch entries and ~300 MB of node_modules in the platform
checkout, and every platform session paid for them in hooks, graph rebuilds and context. Nimish asked for a small
separate repository.

## Decision
1. **Where.** `https://github.com/cornerstonepune/cornerstone-science` (private); local checkout
   `~/cornerstone/cornerstone-science`. History moved with `git subtree split`, so each prototype keeps its commits.
   The folders sit at the repo root (`sun-earth-moon/`, `flower/`), one Vite app each, each with its own `npm test`.
2. **What stays here.** The concept note, the research reports, design-v0 and every ADR about science resources
   (0118, 0122, this one). `docs/research/science-resources/README.md` points across. Decisions are still recorded here,
   because this is where the loop's promise check and Nimish's approvals live.
3. **No loop harness there yet.** The science repo is prototype-first (ADR 0118 decision 1): no hooks, no CI gates, pushes
   to `main` allowed. The four invariants still hold (model writes words and specs, code computes numbers, predict before
   explore, append-only evidence) because the tests in each prototype hold them. A harness arrives when a resource is
   promoted to product.
4. **Data rules follow the code.** No child names, scans or photos of children in that repo or its browser storage; evidence
   rows there carry no identity (ADR 0118 decision 3; CLAUDE.md `pii` rule). Asset licences and source URLs are recorded in
   each spec.
5. **First push is Nimish's.** The loop hook refuses a session's push to any `main`, so the one-line first push was handed
   to him; until he runs it the GitHub repo is empty and the local clone holds everything.

## Consequences
- `prototypes/` and its two `.claude/launch.json` entries are gone from this repo (53841a22f).
- The next prototype is the real-asset path (one real glTF flower with named clickable parts, plus a photo with the part
  marked), which Nimish asked for and the toolchain report recommends: curated open models first, generated second, a human
  eye on every organic shape. It is built in the science repo; what it teaches is written back into design-v0 here.
- ADR numbers in use on branches today: 0119 learning map, 0120 lesson navigation, 0121 reserved for the renumbered M7
  short route, 0122 borrowed skills, 0123 this. Next free: 0124.
