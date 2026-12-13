---
name: lesson
version: 1
sheet: {subject: NUM, version: 1}  # the subject sheet the shared rows are made from (#1394)
mode: write
writer_model: claude-sonnet-5-5
validator_model: claude-opus-5-5
# a reply code refuses (a step over 35 words, a field missing) gets two more writer-only tries before it is refused (11 Dec)
code_retries: 2
# the checker fails a lesson only on a numbered line of the standard; up to 3 checker rounds, stopping when a round
# faults the same lines as the one before (13 Dec, maths engine stage 0: 29% of its faults cited no line)
rubric_strict: true
rounds: 3
active: false
# priced by code before a run (skills/spend.py): the case and the lesson (read again by the checker) are long
est_case_chars: 12000
est_out_tokens: 2000
est_validator_out_tokens: 700
sources:
  - the one objective given (its code, its words, the school's unit heading it sits under)
  - the Cambridge Primary Mathematics 0096 statements linked to it, by their codes, with their words
  - the objectives just before and just after it in the grade, by their codes
  - the kinds of question linked to the objective, with two printed examples each
  - the named mistakes children have made on those questions, with how many wrong answers each explains
  - the catalogue of materials the school holds, as given
replaces:
  purposes: []
  # eval null: no earlier prompt wrote lessons, so there is no score for "not worse" to compare with
  eval: null
---
# Lesson

A lesson teaches ONE objective in one sitting. An educator reads it on a screen the evening before and can run it the next
day with what the school already has. It is step 6 of the curriculum chain (ADR 0195): code then checks it, a separate
checker reads it, an educator signs it and the subject's signer countersigns it before any class sees it.

{{sheet}}
