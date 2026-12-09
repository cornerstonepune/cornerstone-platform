# 0182 — An assessment report diagnoses before it counts, and its child page is written for a parent

Date: 2026-12-08
Goal: none — screens, proved by `apps/web/tests/u185-assessment-diagnosis.spec.ts` (diagnosis) and the engine and web tests of
the assessment note ticket.
Status: ACCEPTED (Nimish, 8 Dec 2026). 16:34 on ADR 0181's live reports: "this is not what I meant ... where the child is
lacking, what is the child good at, where are the conceptual errors ... both at a class level ... and at a child level".
16:37: "visual in nature ... next steps ... without using this kind of machine language". 16:40, on the card "who writes the
parent sentence": "AI writes each child's page". 16:42: an educator can change the wording, or ask the system on the page to
change a paragraph; minimise the educator's work; plain human language, never "good at / bad at", clear actionables, his
own way of speaking as the style. 16:45: per assessment only; the across-assessments picture comes later. 16:46: "go ahead
and build it".
Amends ADR 0181 (its score sheet becomes the evidence under the diagnosis). Keeps 0181 items 2, 3, 5, 7.

## Context
What the data can say, checked 8 Dec: a paper tests one skill set at one level; its questions differ by question type
(`item.template` → `question_type.words`) and signal. Every question of a paper carries the same skills, so the learning
objectives describe the paper, not a question. Each named mistake has a description and a repair hint. Each skill has a
descriptor per level (`skill_level.looks_like`). The 282 prerequisite links are all `proposed`. On live (8 Dec): 28 children
have a checked paper, 123 papers, last checked 7 Dec.
A parent report written by a model already exists (`w4_close/parent_report.py`, goals/w4c-parent-report.yaml): code computes
the facts, the model writes words given no name, `parent_check` and `parent_review` hold the words to the facts, an educator
edits (held to the same facts) and approves; stored in `parent_note`. It covers all of a child's answers: that is the
across-assessments report, parked.

## Decision
1. **A part of a paper is a question type.** For each child and each part: right over answered, said as *got it* (at least
   `report.strong_share`), *getting there*, or *not yet* (below `report.not_yet_share`); seeded thresholds, never in code.
   Each says how many questions it rests on. Shown as *Got it* (green), *Getting there* and *Keep practising* (both amber,
   told apart by word and icon): **no red** anywhere in these reports (Nimish 16:49: "we don't generally try and use red ...
   mostly encouraging").
2. **A conceptual error is a named mistake**: what it looks like, the child's own answers that show it, what to do. Seen
   `state.repeat_min` times on the paper it is a pattern; once, "seen once: may be a slip". A wrong answer with no named
   mistake is never guessed.
3. **The class page** (code only, no model): one sentence; per part, the children in three teaching groups (ready to move on /
   needs practice / needs reteaching); the commonest named mistakes with how many children, what to do, and who. Groups to
   teach, never a ranking.
4. **The child page leads with a note written for a parent**, below it the code's diagnosis, then the evidence. The note is
   the existing parent report's machinery given one assessment's facts: a new purpose `assessment_note` (prompt seeded,
   scored by `engine eval` before it is active), words held to the facts by the same checks, plus "good at", "bad at" and the
   school's banned words refused. **Bullet points** under three headings (Nimish 16:49): where the child is (strong points
   first); where the effort goes next, said as development, never as what the child lacks; one small everyday thing to try
   at home for that topic. A class activity only when the mistake's own `repair_hint` says it: never invented ("I don't know
   how we will get the bundles and the sticks this week ... don't make those things up"). The prompt is short, built on
   these rules. Stored in `parent_note` with the assessment's key (`parent_note.assessment_key`; null is the
   whole-child report).
5. **An educator changes words in two ways**: types over a part (held to the facts, kept as a new version, as today), or asks
   for a change in a sentence ("simpler", "this is not right") and the model rewrites only that part
   (`assessment_note_rewrite`, seeded and scored), held to the same facts; a rewrite that adds a number, skill or claim the
   facts do not hold is refused with why. The model never sees a name.
6. **One tap approves a class**: "Approve all" on the class page approves every kept, current, unapproved note of the
   assessment in the educator's name; a note out of date with its answers is written again, never approved. Nothing is sent
   to a parent by this ADR: sending stays behind the second approval (`20261208090000_one_approval_list`).
7. **The style is Nimish's brief of 16:49** (above), with the coordinator's example he liked as the one example (its "carry"
   becomes "exchange", the school's word). Version 1 ships inactive; three pages from real papers go to Nimish before it is
   scored and made active.
8. **"Go back to" waits** for confirmed prerequisite links.

## Consequences
- Migration: `parent_note.assessment_key text` + index (child_id, assessment_key). Thresholds `report.strong_share` 0.8 and
  `report.not_yet_share` 0.5 join `supabase/seed/thresholds.json`.
- Two prompts and their gold sets; `engine eval` runs on the server (engine-eval workflow) and spends.
- The worth of conceptual errors depends on how many wrong answers carry a named mistake; measure on live.
- Parked: the across-assessments child picture (the existing parent report and a term page).
