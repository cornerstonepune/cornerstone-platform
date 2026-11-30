# 0122 — Borrowed teaching skills become our prompt rows; the scene, the numbers and the checks stay ours

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026: "if there are actual prompts and skills, like actual MD files
that we can replicate and which can save our work ... I think we should really use that"; on the licence: "forget about
that license bit. This is something we'll figure later").
Goal: none — a decision about sources; nothing is built by this ADR. Its check arrives with the ADR that rewrites
docs/research/science-resources/design-v0.md after the second prototype (ADR 0118, decision 5).

## Context
Three outside repositories were read on 30 Nov. Two give little (lesson-builder: English courses; skills-for-course-creators:
a link list). Two give something real:
- `GarethManning/education-agent-skills` (1,051 stars, changed 29 Nov 2026): about 165 teaching-design skills. Each is one
  markdown file with a typed input, a typed output, its research sources, and the repository carries scored test cases
  (`evals/`). That is the same shape as our `prompt` row + `eval_case` (PROJECT.md §2: prompts are rows with a scored eval).
- `lowwwbank/anything-to-course` (MIT): a lesson rulebook with an author checklist (attempt before explanation, confidence
  before the reveal, feedback that names the cause of an error, a return at +1 day / +7 days / about a month).
Only `retrieval-practice-generator` was opened in full so far; the rest were chosen by name and description.

## Decision
1. **Use the Manning files as the starting text of our prompts**, one file per wording step of the science pipeline, instead
   of writing those prompts from nothing. First picks, by gate of design-v0:
   map: `learning-progression-builder`, `mental-model-mapper` · resource plan: `phenomenon-based-unit-anchor`,
   `hinge-question-designer`, `dual-coding-designer`, `cognitive-load-analyser` · explain and feedback:
   `self-explanation-prompt-designer`, `erroneous-example-designer`, `stuck-and-error-diagnosis-coach` · revise:
   `retrieval-practice-generator`, `spaced-practice-scheduler` · review: `assessment-validity-checker`.
2. **They enter as seeded `prompt` rows, never as an installed plugin.** Each row is cut to our output (a section of the
   spec), carries its source file and commit, and is active only after `engine eval <purpose>` is scored. Their eval cases
   are the starting eval cases.
3. **anything-to-course's checklist becomes code**: pass/fail checks in the spec validator, not a prompt.
4. **What stays ours, because nobody ships it:** the spec format, the one renderer, the validator, every computed number
   and the answer a child is checked against, the append-only evidence rows.
5. **Licence is deferred by Nimish, recorded as a fact:** the Manning collection is CC BY-SA 4.0 (share-alike), not MIT.
   Keeping the source file and commit beside every borrowed row (decision 2) is what makes that cheap to settle later.

## Consequences
- Nothing is seeded until the flower prototype is finished and an educator has played both prototypes (ADR 0118). The first
  proof is small: run two of the picks on the flower topic and compare with the spec written by hand.
- Later, outside science: `cpa-sequence-designer`, `worked-example-fading-designer` and `practice-problem-sequence-designer`
  are candidates for the maths question bank. Not decided here.
