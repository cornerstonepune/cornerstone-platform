---
name: question-objective
version: 2
mode: choose
writer_model: claude-haiku-4-5
validator_model: claude-opus-5-5
active: false
max_choices: 1
sources:
  - one kind of question (a skill set and one template), its words from the school's question types and two of its questions as printed
  - the grade's learning objectives under the kind's registry skills, shortlisted by code (the engine skill's registry links, then the objectives under those registry skills, the same grade, not retired)
  - the links code makes when the shortlist holds one objective, kept as the gold cases
---
# Question objective

Every question of one skill set and one template is made by one rule, so one link says which objective all of them count
towards (ADR 0195 item 3). This standard picks that objective from the shortlist code gives. A separate checker reads the
pick without the reason, and the subject's signer approves it at gate G1 before any question is shown under it.

## The standard

1. **One objective.** Choose exactly one: the objective a child shows when the child answers these questions right. Never
   two; a kind of question counts towards one thing.
2. **Read the questions, not the code.** Say to yourself what the child does in the two examples (adds two numbers in
   columns, finds the missing number, spots the mistake in a worked sum, answers a word problem) and on what numbers. Choose
   the objective whose words name that doing. A template's code is a label, never the reason.
3. **The doing, then the range.** Among objectives of the same doing, choose the one whose range or size of number fits
   the examples (within 20, 2-digit, 3-digit and so on).
4. **The form of the question counts.** A missing number, a mistake to find or a word problem is its own doing where the
   list holds an objective for it; otherwise it counts towards the objective of the sum inside it.
5. **Same grade only.** The list holds only the grade's objectives. An objective that looks right but belongs to another
   grade is never chosen, even if its words fit better.
6. **Never empty, high only when exact.** `confidence` is high only when the objective names the same doing on the same
   range as the examples. Otherwise choose the nearest, set `confidence` to low and say in `assumption` what differs.
7. **Copy the code exactly** from the list. A code that is not on the list is refused.
8. **On a retry**, `failures` holds the checker's reasons the first pick was refused: answer each of them.
9. **The reason names the words** of the examples and of the objective that decided it, in one sentence. Say "educator",
   never "teacher".

## What the checker judges

The checker answers one question: **is the chosen code the right objective for these questions?** It faults only lines 1
to 5 and 7, and only when the choice breaks them: another objective on the list names the doing, the range or the form
better, or the code is of another grade or not on the list.

- An objective that names a doing and no range of number fits any range of that doing; it is not "inexact" for that.
- `confidence`, `assumption` and the reason (lines 6, 8, 9) are the maker's notes for the signer. Code fills them in its
  own words, including "(words: …; chosen: …)" and "no word of the words is in …: the nearest was chosen". They are never
  a fault on their own: a right choice with a thin or clumsy note passes; a wrong choice fails whatever its note says.
- The template's words (`words`) are the school's label for the kind and can disagree with how an example is printed;
  that is not the maker's fault.

## Cases (how the files were made)

- `gold.json` (remade 9 Dec 2026): 40 kinds of Grades 1–4 maths question, 20 held and 20 tune, 8 to 11 a grade, over many
  skill sets (addition, subtraction, missing numbers, word problems, multiplication facts and methods, sharing and
  division, data from a tally, number patterns, estimating, explaining a claim). Each case's inputs and shortlist are
  what `engine curriculum link-questions` builds for the kind (`link_questions.plan` on the 9 Dec local copy of the
  school's rows), with each objective's current title as its name and unit as `what`. A shortlist of more than six keeps
  the answer and its five nearest objectives; a shortlist of fewer than three gets siblings of the same grade and unit.
  The answer is the objective this standard picks (the doing, then the range, then the form of the question; same grade
  only). Only kinds whose answer is clear to a careful educator are kept; kinds with no fitting objective on the list
  (G3 written subtraction, G3 factors, G4 grid multiplication and others) are left out. The answers are model-judged
  (Claude Opus, by this standard), to be confirmed at G1 sign-off.
- Why remade: the first set was one topic (G3 and G4 subtraction, the same three options for every case) and its answers
  were code's single registry link, so subtraction kinds pointed at an addition objective and missing-number kinds
  ignored the missing-number objective beside them; its option names were stale titles.
- `planted_bad_gold.json` (goalpost B2): for each gold kind, two wrong picks: a sibling objective of the same grade and
  unit (another objective on the list where the unit has none), and an objective of another grade under the same
  registry skill, added to the options.
- `smoke.json`: maths kinds with several candidates in three grades, and two English kinds written for the test (made-up
  words and examples, the grade's real English objectives as options); option names refreshed to current titles and
  retired objectives dropped, 9 Dec 2026.
  Second fix (9 Dec evening): that refresh had left three cases with no fitting objective on the list (G3 and G4
  addition lost their strategies objective; G2 "read the word" had none in G2), so smoke measured nothing but a forced
  guess. Each case now lists its fitting objective with its title as stored; the G2 English kind is now dialogue
  punctuation. The G1 missing-number kind keeps its nearest (subtraction facts within 20): G1 has no missing-number
  objective.
- The examples are the bank's own printed questions (names come from the maths library's word templates); no textbook
  text and no child's data.
