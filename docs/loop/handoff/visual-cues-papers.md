# Handoff: the look on assessments and the curriculum tables

- **Assessments list**: each paper shows where it is as a four-part bar (Make, Upload, Check, Publish), its kind with a drawing, its class as a stage chip (`components/paper-way.tsx`).
- **One assessment**: the title is the paper's name; class, level, kind, day and copies are chips under it; each child's copy leads with the child's initials. With nothing left to do the main button opens the class report.
- **Upload papers**: the week's files, pages and answers to check are chips, not a sentence.
- **Tables**: a column called Class, Grade or Classes is drawn as stage chips by the table itself (`data-table.tsx`, `lib/grade-said.ts`); subjects wear their own colour in the question bank and the curriculum checks.
- **Fixed on the way**: Skills and levels drew the curriculum tabs twice.
- On a phone the filters sit in one sliding row.
