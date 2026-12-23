# Handoff: fewer things to press on the crowded pages (23 Dec 2026)

- Asked: Nimish, 23 Dec: "overwhelming", "quite a bit of text", "do everything right to get this score to 100". ADR 0295; the measure is the Calm number of `docs/ux/nav`.
- `components/filter-bar.tsx`: a segment with `pick: true` and more than `PICK_FROM` choices is drawn as a dropdown with counts. Used for grade, class and role on Families, Staff, Assessments, Parent notes and Fees.
- `components/trail.tsx`: Back only. My day: the day switch shows on Today only. Ask: the example chips go once a page asks for quiet.
- Assessments: Class only when the grade has two or more, Subject and Week behind More filters, no Children link at the foot (each row has its own next step), and the Levels column narrower so Next fits on a 1360 laptop.
- Tests that read tags now read the dropdown: u3-marking, u77, u94; u60 and u73 read the title Staff; u240 reads Add a note.
- Not done: the week timetable (each lesson is a thing to press), Notices (its grade buttons are the audience), the question bank and the curriculum sign-off stay over the limit; ADR 0295 says why for the first and the third.
