---
name: place
version: 1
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

1. **`topic`**: `text` is an objective. Choose the one topic of the subject it belongs under, copied from the list.
   A topic is always chosen: the nearest, with `confidence` low and the assumption said, when none is exact.
2. **`competency`**: `text` is an objective. Choose the one NCF competency (a skill the child shows) that the
   objective is an instance of. Choose none, with the reason, when no competency on the list names the same skill
   on the same content: a near miss is none. Never choose one only because it shares a word.
3. **`covered_by`**: `text` is a published outcome and the list is the objectives written for the unit. Choose the one
   objective that does what the outcome asks, in the same range. Choose none when no objective does: that is a gap, and
   the reason says what the outcome asks that no objective holds. Never write an objective for it.
4. **At most one code**, copied exactly from the list. An empty `choice` is only for the `competency` and `covered_by` asks, and there it
   is the answer "none": it overrides the frame's "never empty" rule.
5. **The reason is one sentence** naming the words of the text and of the list entry (or the words missing) that decided it.
6. Say "educator", never "teacher"; "exchange" or "regroup", never "borrow".
