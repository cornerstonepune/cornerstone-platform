# 0202 — Before the lesson prompt passes its score, it may write unsigned drafts, and only drafts, for Nimish's blind read

Date: 2026-12-10
Goal: none — a rule, proved by `packages/engine/tests/test_curriculum_lessons.py::test_an_unscored_prompt_writes_only_drafts_that_no_one_can_sign_live`.
Status: ACCEPTED (Nimish, 10 Dec 2026, 07:33 IST, card "Simplify lessons: drafts on, looser steps, your read of 30 is the gate?": "Yes, simplify and write G2 today"; he had asked
"whats the issue in writing lessons ? are we overcomplicating it ?")
Amends ADR 0195 goalpost A6 ("no prompt live without a score") for the lesson maker's drafts only. Nothing becomes `live`.

## Context
Six scorings on 9-10 Dec moved the lesson maker from gold 0 to 0.33 (bar 0.7) while the checker reached catch 1.0. The bar is
read off six example lessons judged by a literal Opus checker; each rule added to the standard became a new way to fail. The
engine rightly refuses to run an inactive prompt, so no lesson could be written for the reader who decides quality: Nimish (B1,
27 of 30 in a blind read).

## Decision
1. Config `curriculum.lessons.unscored_drafts` (true from 10 Dec 2026). While it is true and `skill.lesson` is not active,
   `engine curriculum lessons` asks the prompt by its version and writes every lesson that passes the code rules AND the
   checker with status `draft`, never `checked`.
2. `lessons-sign` signs only `checked` lessons, so a draft can never go live (ADR 0200 untouched).
3. `engine curriculum lessons-sample --grade G2` (run `lessons_sample_g2`) picks 30 drafts by a hash of their codes for the
   blind read.
4. A step may be 35 words (was 25): the limit refused more lessons than any other rule, and an educator reads a step, not a
   tweet.
5. The tenant's daily model budget `llm.daily_budget_inr` is 3,000 (was 1,000), so one grade can be written in a day.

## Consequences
- When the prompt passes its bars (or Nimish's blind read passes and he says so), set SKILL.md `active: true` and the flag to
  false; drafts are then re-checked or rewritten as `checked` before any sign.
- Switch the flag off to stop drafts at once; drafts already written stay unsigned.
