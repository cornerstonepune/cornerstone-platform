# 0200 — Until educators sign on the portal, the maths signer alone makes a lesson live, and the lesson says so

Date: 2026-12-09
Goal: none — a rule, proved by `packages/engine/tests/test_curriculum_lessons.py::test_the_database_refuses_a_live_lesson_with_neither_a_countersign_nor_the_pre_educator_mark` (the database refuses) and `packages/engine/tests/test_curriculum_lessons.py::test_with_the_exception_off_or_by_anyone_else_nothing_goes_live`.
Status: ACCEPTED (Nimish, 9 Dec 2026, 23:05 IST, project thread "Build maths lessons for G1–G4": "Let's get it live. I'm giving
you the authority. Create an exception, maybe, because all of this is right now required. Once the educator starts using the
portal and all, we'll switch that rule on.")
Amends ADR 0195 items 5 and 7 (gate G2) for lessons only. Does not touch parent notes (ADR 0196: each note is signed by its
educator, one at a time), units or question links.

## Context
ADR 0195 makes a lesson live only after an educator signs it and the subject's signer countersigns it, held by the CHECK
`lesson_live_is_countersigned`. Educators do not use the portal yet, so no G1–G4 maths lesson could go live, and Nimish wants
the whole maths scaffolding live now.

## Decision
1. Config `curriculum.lesson.single_signer_until_educators` (true from 9 Dec 2026). While it is true, `engine curriculum
   lessons-sign --grade <G> --by <signer>` (fixed runs `lessons_sign_g1..g4`) makes every `checked` lesson of the grade live,
   signed by the subject's named signer (`curriculum.signer.NUM`, Nimish) alone. Anyone else, or the flag off: refused, nothing
   written.
2. Every such lesson carries `lesson.pre_educator = true`. The CHECK now reads: live needs a countersigner OR the pre-educator
   mark, and a pre-educator lesson names no countersigner. Maker, a different checker and a signer are still required (A5).
3. Only lessons that passed code's rules and the separate checker reach `checked`; refused ones are on the gap list
   (`curriculum.gap.lesson.<lo>`) and stay out.
4. When educators start (Nimish switches the flag off), pre-educator lessons go to their class educator for the G2 signature;
   until then goal A5 counts them as signed by the named signer, and the count of pre-educator lessons is visible by query.

## Consequences
- Migration `20270321100000_lesson_pre_educator.sql`: one column, the CHECK replaced, one CHECK added. Additive.
- The B1 blind read (30 lessons) and B4 (educator edits) are still owed; nothing here passes them.

## Rejected
- Signing as an educator on someone's behalf: it would forge the check the gate exists for.
- Dropping the CHECK: the exception must be visible on every row and reversible by one setting.
