# 0168 — A question can be left out of an assessment's marks (S22 R9)

Date: 2026-12-07
Goal: none — a marking rule and a Check-page action, proved by the engine test of ticket 9a (the write, the rebuild), the browser tests of
ticket 9b (every count, and the key test) and ticket 9c (S22 R9a/R9b) when built.
Status: accepted, 8 Dec 2026. Nimish ran `loop approve S22-check-answers` (drawing S22 R9a/R9b) and asked for all of it to go live ("one command to approve all of this... so that all of them can go live"), which covers the live migration 20270306090000. Built under his 7 Dec night exception.

## Context
Nimish, 7 Dec 2026: "if an educator wants to not include that question in the final marks. So if a student left something blank because
the representation of the question was not clear, but the student got the concept right, there should be an option also for a question
to be not considered in the final marking." His example: the lattice boxes 5a–5d, left blank by most children because the format
confused them, while the final product 5e is right. Today every box counts in the mark ("12 of 23"), in By skill, and as evidence of the
skill, so the format's fault reads as the children's.

There is no assessment table. An assessment is a key the website derives from each paper: kind~class~week~set
(`assessment-key.ts`; `weekSql`/`setKeySql` in `lib/queries-papers.ts`). A library worksheet is one `sheet_template` shared by the
class; a paper drawn for each child (home assessments, chosen papers, a maker's class paper) has its own template and item rows, so an
`item_id` alone names a question on one child's paper, not "question 5a of this assessment". An answer is an `item_result`
(one per box, `rid`); its question's number on the page is `result_slot(item_key, raw_read)`, the letter its place among the item's
`responses`. The assessment's chosen name is already a `change_log` row keyed by the assessment key (table `assessment`, op `name`).

## Decision
1. **Once, for the whole assessment.** An educator leaves a question out for every child's paper of the assessment: signed off or not,
   and any paper of it read later. Never for one child (marks across a class would stop being comparable). The answers stay as written,
   read and marked; nothing is deleted or edited.
2. **Where it is kept: the one history log, no new table.** A leave-out is one `change_log` row: `table_name = 'assessment'`,
   `op = 'leave_out'`, `row_id` = the assessment key, `after` = `{slot, rid, template, label, why, item_id}`, `reason` = the words
   ("The format confused the children", "A printing mistake", "Not taught yet", or what the educator typed for "Something else"),
   `staff_id`/`origin`/`at` = who and when. **Put back** is a later row, `op = 'put_back'`, the same `{slot, rid, template}`. The newest
   row for a question stands; both stay (rule 4, `change_log` is never edited). A small table was weighed and refused: the budget asks
   why it cannot be a row in a shared table, and `change_log` already holds this kind of word about an assessment (its name), with who,
   when and why built in. The table budget does not move.
3. **How a question is named across children:** its number on the page (`slot`), its box (`rid`) and its kind of question
   (`item.template`, e.g. `LATTICE`). On a shared worksheet that is exactly one item. On papers drawn per child it is the same kind of
   question at the same number; a different kind of question that happens to sit at that number on another child's paper is not left
   out. A question with no number on the page (`slot` empty: an old library read) cannot be left out; the engine refuses it.
4. **Which assessment a paper is, in SQL:** a new view `paper_assessment` computes the same key as the website (one definition in SQL,
   commented to change with the two TS fragments). Ticket 9b adds a test that the two agree on every paper of the test database. A
   paper read later is covered because the match is made when it is read, never stored per paper.
5. **What leaves the question out** (the migration, tickets 9a and 9b): `question_left_out` (the questions out now) and `answer_left_out`
   (every answer they cover, with who, when and why) are views. Then:
   - **evidence:** `evidence_placed` (the one door to `graph_answer`, `graph_level_window`, `graph_skill_states`, `next_difficulty`,
     and so `child_skill_state`) skips a left-out answer; `item_stat` (a question's right rate) skips it too. The `evidence_event`
     rows stay (append-only); put back, they count again. Sign-off is unchanged: it still writes evidence for every settled answer.
   - **marks and counts** (ticket 9b; the engine's two in 9a): right / scored / blank / waiting / candidate in `paperRows` and `paperAnswers` users
     (`lib/queries-read.ts`), `papersCte` (`lib/queries-papers.ts`, so the paper's stage and the assessment's score), `queries-children.ts`,
     `children-peek.ts`, `question-review.ts`, the engine's `copy_scores.tally`, `chain_picture.py`, and the mistakes named on the week
     note (`queries-week-note.ts`) and the child's mistakes (`queries.ts`). Each gets the one condition
     `not exists (select 1 from answer_left_out x where x.item_result_id = r.id)` (or reads `evidence_placed`), and the paper rows also
     say how many were left out. Reader trust (`kind_trust`, read corrections) is not a mark and keeps every answer: the reader still read it.
   - **sign-off:** a left-out answer never holds a paper (it is not counted in `left`/`waiting`); if it was never settled, it stays a
     candidate with no evidence, and waits again only if it is put back.
   - **the record:** a child's history (`child_history.py`) keeps showing the answer; the Check page shows it greyed (R9b).
6. **Rebuild.** The engine's leave-out and put-back (`w3_read/leave_out.py`, route `POST /assessment/leave-out`) write the row(s) and,
   in the same transaction, `rebuild_child_skill_state` for every child with a paper in the assessment, so levels and next difficulty
   move at once. A paper read later rebuilds its child at sign-off, as today.
7. **Who may do it:** whoever may sign off papers of that assessment: the web action asks `deciding("papers")` and `mustSee(me, "papers", …)`
   for every paper of the assessment (refused if any is out of reach), then calls the engine with the person's email; the engine finds the
   staff row (`who.who`) and refuses an unknown person. No database role gains a write: `change_log` is written by the engine as today.
8. **The dialog** (R9a): ⋯ on a row → "Leave question 5a out of the marks…" → one dialog: for all N children of the assessment; Why
   (four choices, "Something else" needs words); "Also leave out" the item's other boxes, ticked, never the box with rid `ans` (the
   question's answer, like 5e), which can be left out from its own row. One press writes one row per box. R9b: the rows greyed with
   "Left out of the marks" and "By ‹name›, ‹date›: ‹why›. Put back"; the summary adds "N left out of the marks"; the mark reads
   "12 of 19"; By skill reads "5 of 7 right · 4 left out". Put back is one press, no dialog.

## Consequences
- One migration, `20270306090000_a_question_left_out_of_the_marks.sql`: three views added, `evidence_placed` and `item_stat` given one
  condition each (same columns). Add-only; on live it changes nothing until the first leave-out row exists. The anti-join costs one
  scan of a tiny view per query; with no question left out it is empty.
- Three tickets: 9a engine (write, put back, rebuild, the engine's counters), 9b the website's counts and the key test, 9c the Check
  page (menu, dialog, greyed rows, words); 9b after 9a, 9c after 9b. Editing S22 voids its approval until `loop approve S22-check-answers`.
- Risk: the key is now defined twice (TS and the view). The test in 9b is the guard; a later ticket can make the website read
  `paper_assessment` and drop the TS fragments.
- Risk: on papers drawn per child, "the same question" is the same kind at the same number. If Nimish wants it narrower (only the very
  same item) or wider (every box of that kind anywhere on the paper), it is a change to `answer_left_out` alone.
- Settled by Nimish, 8 Dec 2026 (02:39 UTC): not coordinators only. "An educator is not some random person... they should have the power." Item 7 stands: whoever may sign off every paper of the assessment, the class's educators included.
