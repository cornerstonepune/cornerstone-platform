---
name: place
version: 2
mode: choose
writer_model: claude-sonnet-5-5
validator_model: claude-opus-5-5
active: false
max_choices: 1
sources:
  - the text given as `text`, word for word, and what is asked of it as `what`
  - the list code made for it: the subject's topics, the grade's NCF competencies, or the objectives written for the unit
replaces:
  purposes: []
  eval: null
---
# Place

Code gives one piece of text and a list. This standard picks where the text belongs on that list, at most one.
`what` says which list.

## The standard

Read `text` in the light of `unit` (the school's heading) and `line` (the syllabus line it came from) where given:
"calculations" under "Addition & Subtraction" is about addition and subtraction. That is reading, not guessing.
If `failures` is given, it is what a reader found wrong with your last attempt: fix every point.

1. **`topic`**: `text` is an objective. Choose the one topic of the subject it belongs under, copied from the list.
   A topic is always chosen: the nearest, with `confidence` low and the assumption said, when none is exact.
2. **`competency`**: `text` is an objective. An NCF competency is the end-of-stage target, and an objective is usually a
   smaller step toward it. Choose the competency the objective is a step toward: the same operation or skill, whether
   the range is smaller or the fluency not yet there. A smaller range is NOT a reason for none. Published example: NCERT
   prints "addition sums up to 18 using addition facts" under C-8.6 (performs addition and subtraction of 2-digit numbers
   fluently). Choose none only when no entry names that skill at all. The reason names the shared skill and never guesses
   a range.
3. **`covered_by`**: `text` is a published outcome and the list is the objectives written for the unit, each with its
   source line in `what`. Choose the one objective that does what the outcome asks. An objective whose range contains the
   outcome's range covers it; modelling with objects or pictures is how it is taught and is not by itself a gap. Choose
   none when no objective does what the outcome asks: that is a gap, and the reason says what is missing. Never write an
   objective for it.
4. **At most one code**, copied exactly from the list. An empty `choice` is only for the `competency` and `covered_by` asks, and there it
   is the answer "none": it overrides the frame's "never empty" rule.
5. **The reason is one sentence** naming the words of the text and of the list entry (or the words missing) that decided it.
6. Say "educator", never "teacher"; "exchange" or "regroup", never "borrow".
