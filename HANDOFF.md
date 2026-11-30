# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 (research session; context full) · **By:** coordinator (Fable 5.1) · **Branch:** plan/science-resources (new, no PR)
**Milestone:** none — this session answered Nimish's question "how would a topic → learning map → 3D resource system work". M7 (profile groups) is UNCHANGED on plan/profile-tickets, PR #956; its handoff is in that branch's HANDOFF.md (commit 5eb35440c).

## State
- Research is in docs/research/science-resources/: concept-note.md (Nimish's Google Doc, text only; its concept-map images did
  not export), landscape-2026-11-30.md, toolchain-2026-11-30.md, learning-map-2026-11-30.md (three subagent reports, verbatim),
  design-v0.md (coordinator synthesis: 6-gate pipeline, where it lives in this platform, M-A..M-D build order, 4 open questions).
- Nothing decided. No ADR (no decision yet). No PROJECT.md change. No code.
- Key facts: "anatomy" skill = wheresryan22/anatomy (isometric cut-aways, MIT), not human anatomy; "motion" = Claude Motion
  (closed, Team/Enterprise). Nobody ships topic→verified science sim for ages 8–16. Evidence: predict-before-trial teaches,
  3D fidelity alone does not. LLM maps get prerequisite direction wrong → ground in a seeded teaching sequence + approve.

## Next step
1. Nimish reads design-v0.md and answers its 4 open questions (delivery surface, approver, asset budget, truth order).
2. If he says go: ADR 0118 (science resources pipeline shape + stack), PROJECT.md new milestone block (M-A map step first),
   GLOSSARY terms (concept node/edge, resource kind, scene spec, anchor), schema seeds for SCI subject + concept tables,
   wireframes for the anchor/map approval screens, which Nimish then approves. Then loop-ticket.
3. M7: unchanged — CI green on #956 → merge → close #954 (see plan/profile-tickets HANDOFF).

## Needs Nimish
- Answers to design-v0.md "Open questions". Approve the skill→group list for M7 (separate thread).

## Don't repeat
- Don't re-run the three research threads (~490k subagent tokens); read the saved reports. Don't touch plan/k1-pilot-offers.
- Next free ADR: 0118. Use database pg_profile on 54329 for M7 tests.
