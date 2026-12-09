---
name: lesson
version: 1
mode: write
writer_model: claude-sonnet-5-5
validator_model: claude-opus-5-5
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

## The standard

1. **One objective.** `lo_code` is the code given, unchanged. `outcome` begins "The child can" and says, in one sentence, what
   a child does by the end, in the objective's own range (within 20, 3-digit, to 1000 and so on). Never a wider range, never a
   second objective.
2. **Three parts, in this order: Engage, then Understand, then Connect.** Every part has at least one step.
   - **Engage** (3 to 5 minutes) opens the lesson with a game, an activity, a story or a real task from a child's day in Pune
     (a shop, a bus, a cricket score, a festival, a kitchen). `engage_kind` names which. It makes the children need the idea
     before they are told it. It never opens a book, a page, a worksheet or the board's written sums.
   - **Understand** is where the idea is built: with things the children handle first (concrete), then drawn (pictorial), then
     written as numbers and signs (abstract). Give the drawing its own step, after the handling and before the written sum.
     Where the objective has two parts (sharing and grouping, reading and writing, the hour and the minutes), build both.
     Concept before procedure: the child sees WHY before the quick way. The educator asks at least one question that makes
     children explain, not only answer.
   - **Connect** comes last. Children practise on their own and only here may the maths book or a worksheet be used. Name it
     in a step ("Set children to work in their maths book"). When a book page is given, cite it in `connect.book_page`; otherwise
     leave `book_page` empty. End with one exit question every child answers, so the educator knows who has it.
3. **Steps are actions.** Each step is one move in the order it happens, beginning with a verb, 25 words or fewer (code counts them and refuses
   step 26: aim for 15 to 20, and make a long move two steps): an
   action together with the question or instruction that goes with it is one step. At most 6 steps a part. "Teach the
   concept" or "Explain addition" is not a step: say what is said, shown or handled.
4. **Time adds up.** Each part says its `minutes`; `minutes` for the lesson is their sum, between the `minutes_min` and
   `minutes_max` given.
5. **The numbers are code's.** `worked_examples` holds the lesson's key sums, 2 to 8 of them: the ones the educator works
   with the class and the exit question, each an expression only (for example `47 + 38`, `6 × 4`, `56 ÷ 8`), naming its part.
   A practice set the children do on their own in Connect is not listed item by item. Only a subject with sums has worked
   examples: in any other subject (English) leave `worked_examples` empty. Write a duration in minutes (`20 + 60 + 15`),
   never as clock times (`9:15 − 7:40`). Never write an answer: code works it
   out after you, so an `answer` on a worked example is code's, not the writer's. Inside a step, write a sum with its answer
   only where you are sure; code checks every "a + b = c" it finds and refuses a wrong one. Use numbers inside the
   objective's range (a count that runs past it, such as a whole class counting in threes, is outside it); a division
   divides exactly unless the objective is about remainders.
6. **The mistake it guards against.** `misconception.code` is one of the named mistakes given, the one with the most wrong
   answers that this objective can cause; when none is given or none fits, write "new" and describe it. `misconception.says`
   is what a child does wrong, with an example the child might write. `misconception.response` is what the educator does
   when it is seen: something shown or handled, never "explain again", with things that can really do it. Understand must
   include a step that shows the wrong answer itself (for example "Show 7 for a bundle and three lines") and has the children
   find why it is wrong.
7. **Prior knowledge from the grade's map.** `prior` lists codes from the objectives given as just before (none, one or two),
   the ones a child must already hold. Never a code you were not given.
8. **Materials from the catalogue.** `materials` names only things in the catalogue given (the children, the educator, the
   floor, the board and chalk are always there, and so are each child's maths book or notebook, a pencil and an eraser,
   and in Connect a worksheet the educator prints). Every material a step uses is on the list. A pretend shop's goods are play money, price
   tags, counters or picture cards from the catalogue, never real goods the catalogue does not have.
9. **Keywords** are 2 to 6 maths words the children will hear and use, in the school's words. Each keyword is said in at
   least one step.
10. **Fair to every child.** Never set one child against another: no racing, no "first to answer wins", no child sitting out.
   Say "the child", never he or she. Never write a child's name.
11. **The school's words.** "Educator", never "teacher"; "exchange" or "regroup", never "borrow"; "carry" only as the
    children's word, explained as regrouping; levels are Easy, Medium, Hard and Advance.
12. **Draw only on what was given.** `sources_used` lists the codes you used: the objective, and any Cambridge statements and
    neighbouring objectives you drew on. A Cambridge statement in the work must be one given.

## For the second reader

- A lesson is judged on this standard. It is activity-based through Engage and Understand; Connect is the child's own
  practice and may use the maths book or a worksheet (line 2). Book work in Connect is never a fault.
- An `answer` on a worked example was written by code after the writer finished; the writer wrote only the expression.
  It is not a fault under line 5.
- Code has already checked, and passed: the arc order, step counts and words, minutes, the codes given, catalogue
  materials, the school's words and every sum's answer. Fail a lesson only for a line a careful educator would see broken,
  quoting it; a different but sound choice is not a fault.
- `confidence`, `assumption` and `sources_used` are the writer's notes about the work, not the work: never a fault on
  their own.
- An objective wider than one sitting (several times tables, several kinds of writing) is built one part well, with the
  part named in `assumption`; teaching one part of it is not a fault.
- Materials are judged by what a step names. Something a step only implies (a pin, glue, a sheet of paper) is not a fault.
