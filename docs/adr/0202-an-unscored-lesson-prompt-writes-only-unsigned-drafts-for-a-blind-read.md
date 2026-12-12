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

## Amendment, 10 Dec 2026: his read stands in for the score

Nimish read the G2 pack whole (all 29 drafts the checker passed, `/mnt/project-files/lessons/g2-drafts-for-nimish-2026-12-10.md`), said "this is perfect", and chose "Yes, sign all 29 live" on the card "Sign the 29 G2 drafts live in your name, marked pre-educator?" (17:32 IST).

So `engine curriculum lessons-sign --grade G2 --by <signer> --read-drafts` (run `lessons_sign_read_g2`) makes the grade's drafts live along with its checked lessons, under the ADR 0200 exception: named signer only, flag on, each marked pre-educator. Run it before any new drafts of that grade are written, so only what he read goes live. Without `--read-drafts` a draft is still never signed.
Goal: `test_the_signer_who_read_the_drafts_whole_makes_them_live_and_no_one_else_can`.

## Amendment 2, 10 Dec 2026: every grade's drafts go live on his word

Nimish, 21:44 IST: "lessons - i told you to instill into the database. you have my permission." He reads no further packs: every G1–G4 lesson the maker and its checker pass goes live in his name, marked pre-educator, under the ADR 0200 exception. Runs `lessons_sign_drafts_g1` … `_g4` run `lessons-sign --read-drafts` for each grade once its writing is done. The checker still gates: a refused lesson is never written, so never signed. Educators review each lesson once the exception is switched off.
Goal: `test_the_signer_who_read_the_drafts_whole_makes_them_live_and_no_one_else_can`.

Nimish, 10 Dec 23:19 IST: "dont worry about the cap, increases it to 6k if needed- but ensure its done well". `llm.daily_budget_inr` goes from 3000 to 6000 so G1–G4 finish tonight; the lessons budget (₹8,000) and the checker are unchanged.

11 Dec: half the G1–G4 lessons were refused (193 of about 380; 111 by code alone, 74 of them a step over 35 words; 74 by the checker alone, most for children watching instead of handling, or a step that cannot be run). That is the writer, not the checks. Lesson sheet v3 keeps the standard and the second reader's lines word for word and adds "For the writer" notes on those causes, which the second reader is told never to gate on. Drafts ask with it (newest seeded sheet). Run `lessons_retry_sample` writes ten refused objectives again, one or more per cause; the full retry runs only if 6 of 10 pass.

Nimish, 11 Dec 13:11 IST: "continue with the lessons part and finish that". All threads had used the day's ₹6,000 by 12:28 IST. `llm.daily_budget_inr` goes to 8500 (+₹2,500) for the IST day of 11 Dec, which covers the 10-lesson sample and, if it passes its bar, the retry of the 193 refused lessons plus the 10 newly placed objectives (worst case about ₹2,200). Lower it back to 3000 once the lessons are done.

11 Dec, after sheet v3's sample passed 4 of 10 (bar 6): Nimish, 19:16 IST, "fix the writer". Most refusals were code's (a step over 35 words, a field missing), and the writer kept one of them after its single retry. A skill may now name `code_retries` in its front matter: a reply that code alone refused gets that many more writer-only tries (one call each, no validator), and the validator's retry stays one. The lesson skill takes 2. The tries are bounded (at most 1 + 2 + 1 writer calls), and the worst-case price a run guards counts them. Checks are unchanged. Run `lessons_retry_sample2` writes ten other refused objectives, and the full retry runs only if 6 of 10 pass.

12 Dec: the G1–G4 retry is done, so `llm.daily_budget_inr` goes back to 3000, as the 11 Dec note said it would.
