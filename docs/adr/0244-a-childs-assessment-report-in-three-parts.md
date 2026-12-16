# ADR 0244: A child's assessment report in three parts, with the signed note inside it

Status: accepted (Nimish, 16 Dec 2026: "The first part of the assessment essentially shows the summary in terms of the number of
questions, the topic, how many questions did the child get right, and how many questions did the child not get right ... what the
child is good at, what the child needs to improve, and thing to do at home, that needs to be a part of the report itself. Right now
it's not coming as a part of the report ... for every question there is a simple table ... a question, what was the correct answer,
what the child wrote, what is the potential error or the mistake that the child is making conceptually, and then there is an
understanding of that.")
Goal: none — proved by apps/web/tests/u185-assessment-diagnosis.spec.ts (1, 1b, 1c) and u186-assessment-note.spec.ts (6)
Screens: SO-assess-report (/children/assessments/[key]/report/[roll] and /report/print)

## Context
The child's page showed the parent note (ADR 0182/0196) as a separate card above the report and hid it in print; the report's own
boxes, mistake cards and question tiles followed. The note's at-home part never reached the printed report.

## Decision
1. **Part 1, Summary.** Topic (the units of the objectives the answers reach, else the parts' names), questions, right, not right
   (with how many left blank), the one plain sentence (`childSummary`).
2. **Part 2, What the answers tell us.** The note's three parts (where the child is, where the effort goes next, one thing to try at
   home). ADR 0196 holds: on paper (print, and the print-all page) only the newest SIGNED note's words appear, read the way the
   parent's door reads them (`pii.parent_assessment_notes`, here `signedNotes()`), with who signed and when. With none signed, the
   report shows strong points and where the effort goes next worked out by code from the marks, and the home part as "awaiting an
   educator's signature"; a draft's words are never printed. On the child's own page the educator reads, edits and signs the note in
   this part. Then "What this paper checked" (each objective and where the child is on it).
3. **Part 3, Question by question.** One table, paper order: question, right answer, what the child wrote (green / amber), the likely
   mistake (the one a person named, the arithmetic worked back where the engine could, seen N times or once = maybe a slip), what it
   tells us (the school's description of that mistake and one thing to try). Blank and unexplained answers say so plainly.
4. The separate mistake cards and question tiles are removed: the table carries both.

## Rejected
- Printing the draft note marked "draft": a parent could be handed unsigned words.
- Keeping the mistake cards beside the table: the same mistakes twice.
