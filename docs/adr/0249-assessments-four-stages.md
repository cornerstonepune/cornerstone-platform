# ADR 0249: Assessments is one page of four stages, and the type is chosen on Make

Status: accepted (Nimish, 17 Dec 2026 09:27 IST, project thread "Simplify Assessments to four stages": "there are just four stages:
you make an assessment, you upload an assessment, you correct the assessment, you publish the results")
Goal: none. Proved by tests/u213-assessments-one-table.spec.ts and the specs it changed (u16, u33, u75, u9, u134, u186, u17, screens)
Screens: SO-assessments-four-stages (mock on live Grade 3 rows: /mnt/project-files/assessments-4-stages/mock-1440.png)

## Context
Assessments had four tabs (Papers, Home assessments, Upload papers, Every question), three header buttons (Upload papers, Make
an assessment, Parent notes to sign) and nine stage tags (Needs you, To check, To sign off, To approve, Waits for print, With
the children, Being read, Results in, Every paper). Educators could not name the stages. The table's paper names read as
"2-digit × 2-digit + 2 more", and Back, Checked and Signed off were three number columns.

## Decision
1. No tabs. The page is the table. Its only header actions are Make an assessment (primary) and Upload papers.
2. Four stage tags plus All, each with its count. They map the row's next step (lib/assessment-steps): approve and print are
   **Make**; upload and being read are **Upload**; check is **Check**; sign off and results are **Publish**. The page opens on All,
   with the most urgent first.
3. Parent notes are signed from each assessment's own row. In Publish, a paper whose results are in, with notes still unsigned, has
   the next step "Sign N notes", which opens /children/assessments/parent-notes for that assessment. The generic button is gone,
   and the list page stays.
4. The columns are: Topic (the educator's own name, else the topic, else the earlier paper's own title), Skills, Levels (pips plus
   the word, tokens.json meanings.difficulty), Type (the words that print at the top of the paper), Class (only when the classes
   differ), Day, Stage (only under All), one Progress cell ("4 of 5 back · 1 checked · 1 signed off"), and Next.
5. Make an assessment asks for the type first: Class assessment, Home assessment, Evaluation or Class practice. A ready-made
   worksheet is a link under them. The type opens the maker with it chosen. Home assessment starts with each child's own next step.
6. **Name on paper.** Make an assessment and the maker take an optional name of the educator's own (60 letters at most, one line).
   It prints at the top of every paper in place of the type ("Unit 3 check-in: …"), is kept in `sheet_instance.key.title` so an
   edit prints it again, and is given to the assessment as its name (`/assessment/name`), so the list shows it. The kind stays one
   of the four, and no new kind is made for each name. Proved by packages/engine/tests/test_own_title.py.
7. The question bank (/library, /setup/question-bank) is a tab of Curriculum, and the menu lights Curriculum there. /make keeps its
   address, without a tab row.

## Rejected
- Coloured level chips: tokens.json says difficulty is carried by pips and a word, never a colour of its own (ADR 0153).
- Putting To approve under Publish. Approving a home paper comes before printing it, so it belongs to Make.
- Dropping Class practice: live has practice papers, and it prints its own title.
