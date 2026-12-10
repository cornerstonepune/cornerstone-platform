# 0210 — The Curriculum Studio is built with Matt Pocock's skills, inside the repo guard

Date: 2026-12-09
Status: ACCEPTED (Nimish, 9 Dec 2026 23:11 IST: "build the curriculum studio fully using the matt pocock skills; and i
want to really evaluate the quality of development that you do with those skills"; 23:11 IST he chose "Matt's skills
inside the repo guard" on the thread's card.)
Goal: none — a decision about how one build is made, judged by the evaluation report (eval plan in the Studio files), not by a test.
Builds on ADR 0195 (curriculum chain), ADR 0199 (Curriculum lead). Plan and drawings: https://claude.ai/artifact/Ggb8uMxA2dgS2qh6rkLQtv

## Context
The loop vendors mattpocock/skills at abeeaf9, trimmed: `implement`, `implement-spec`, `codebase-design` and `prototype`
were removed, and the loop's reviewer uses the built-in code review. So no build here has used the skills' own build path.
Nimish wants the Studio built with them and the result measured against the loop 0.9 builds of 8-9 Dec.

## Decision
1. For the Curriculum Studio only, work follows mattpocock/skills pinned at commit 1fffdf0 (9 Dec 2026):
   `to-spec` → `to-tickets` (GitHub Issues, label `slice:curriculum-studio`) → `implement-spec` (one integration
   branch, a fresh subagent per ticket using `tdd`, a merger) → two-axis `code-review` → `pr` body.
2. The repo guard stays: no commits to main, loop-guard CI, tokens only, ADR for schema changes, a handoff per PR,
   Nimish's approval for drawings that gate merges, live migrations only with his OK.
3. Dropped for this build: the plan/t<N> seed branch with tests written by the orchestrator, the Sonnet/Haiku builder
   split, `Budget:` lines and the Fable rescue. Hidden tests stay for money and access.
4. Every skill step skipped or bent to fit the repo is logged in the evaluation (Studio's eval/deviations).

## Consequences
- The evaluation compares like with like: same repo, same guard, different method.
- If the skills win on the measures, a later ADR decides whether loop 0.9 adopts them; this ADR changes nothing else.
