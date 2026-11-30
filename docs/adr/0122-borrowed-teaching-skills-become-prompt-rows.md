# 0122 — Borrowed teaching skills tune the curriculum workflow's stations; every change is scored before it is kept

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026: "if there are actual prompts and skills, like actual MD files
that we can replicate and which can save our work ... I think we should really use that"; on the licence: "forget about
that license bit. This is something we'll figure later").
Goal: none — proved by `engine skill eval <station>` leaving exit code 0 for each station tuned under this ADR (line G1 of
docs/loop/notes/curriculum-workflow-spec.md, ADR 0119); the goal file is written on Nimish's yes to the loop.
Corrected the same day (Nimish: "that entire aspect of a teacher putting in the input ... is the end part of it. Right now, we
are more concerned about fine tuning our entire base of grade 1 to grade 4"): the first draft aimed this at the science
prototypes. That was the coordinator's mistake; science (ADR 0118) is a separate exercise and is not touched by this ADR.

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
1. **The target is the Grades 1–4 base, through the curriculum workflow of ADR 0119**, not science and not a new product.
   The base is changed only by that workflow's stations; so "fine-tuning the base" starts by tuning the stations.
2. **A station is tuned by borrowing, then scored.** A new version of `supabase/seed/skills/<station>/SKILL.md` takes its
   teaching rules from named outside files, and is kept only if `engine skill eval <station>` passes every bar in
   `thresholds.json` (`skill_bar.<station>.gold|clean|catch|smoke|not_worse`) and its gold score is not below the version
   before it. Otherwise it is reverted. The outside files, by station:
   objectives (`learning-objective`): `learning-progression-builder`, `competency-unpacker`, `kud-knowledge-type-mapper` ·
   place (`skill-link`, `placement`): `learning-progression-builder`, `scope-and-sequence-designer` ·
   align (new): `curriculum-crosswalk`, `coverage-audit`, `developmental-band-translator` ·
   teaching card (new): `explicit-instruction-sequence-builder`, `lesson-opening-designer`, `cpa-sequence-designer` ·
   activities (`activity`, `materials`, `rubric`): `criterion-referenced-rubric-generator`, `differentiation-adapter`,
   `practice-problem-sequence-designer` · questions (`question`): `retrieval-practice-generator`, `hinge-question-designer`,
   `erroneous-example-designer` · checker (each station's validator): `assessment-validity-checker`, and
   anything-to-course's author checklist.
3. **The tuning loop never edits what it is measured by:** answer keys (`gold*.json`, `planted_bad_gold.json`, `smoke.json`),
   `contract.json` and the bars. Those are Nimish's (ADR 0119, rule 1a).
4. **Each borrowed version records its source file and commit** in the SKILL.md header.
5. **Licence is deferred by Nimish, recorded as a fact:** the Manning collection is CC BY-SA 4.0 (share-alike), not MIT.
   Decision 4 is what makes that cheap to settle later.

## Consequences
- Measured on 30 Nov with `engine skill eval all --estimate`: six stations can be scored today (activity, capability-link,
  learning-objective, placement, skill-group, skill-link; about ₹888 for one scoring pass of all six). Five cannot be
  scored at all (behaviour, materials, question, rubric, topic: "no held cases yet"); they need a larger answer key first.
- Only `placement` is active. No G1–G4 row changes until stations pass and the workflow's publish step exists (ADR 0119).

## Correction, 30 Nov (after the files were read in full)
Manning @ f1a496e012e9efe3fe2969d238b667d0bf710653, anything-to-course @ f11bbf21572a9864759929946c2c3da6857e1744. Of six files read
for the three spine stations, four add nothing our SKILL.md does not have. Worth taking: for `skill-link`, a test that tells
adjacent steps apart (learning-progression-builder); for `learning-objective`, the condition must not add a second skill
(assessment-validity-checker). `topic`: nothing. The files for align, teaching card, activities and questions are unread.
Found while reading: `skill-link` allows two homes (`max_choices: 2`, rule 2) and always picks the nearest (rule 6), which is
how two-home rows are made, and its 32 gold cases choose objectives, not skills, so its score does not measure placing.
