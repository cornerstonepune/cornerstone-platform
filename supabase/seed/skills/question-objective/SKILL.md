---
name: question-objective
version: 1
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

## Cases (how the files were made)

- `gold.json`: the 37 kinds of Grades 1–4 maths question whose shortlist holds one objective (9 Dec local copy of the
  school's rows), each with that objective as the answer and up to four sibling objectives of the same grade and unit
  heading as the other options. Code is certain of these: the registry leaves one objective.
- `planted_bad_gold.json` (goalpost B2): for each gold kind, two picks made wrong by code: a sibling objective of the same
  grade and unit heading, and an objective of another grade under the same registry skill (added to the options).
- `smoke.json`: maths kinds with several candidates in three grades, and two English kinds written for the test (made-up
  words and examples, the grade's real English objectives as options).
- Made by a one-off query over the local copy: the kinds, shortlists and examples as `engine curriculum link-questions`
  builds them. The examples are the bank's own printed questions (names come from the maths library's word templates); no
  textbook text and no child's data.
