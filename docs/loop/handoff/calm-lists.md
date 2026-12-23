# Handoff: fewer things to press on the crowded pages (23 Dec 2026)

- Asked: Nimish, 23 Dec: "overwhelming", "quite a bit of text", "do everything right to get this score to 100". ADR 0295; the measure is the Calm number of `docs/ux/nav`.
- `components/filter-bar.tsx`: a segment with `pick: true` and more than `PICK_FROM` choices is drawn as a dropdown with counts. Used for grade, class and role on Families, Staff, Assessments, Parent notes and Fees.
- `components/trail.tsx`: Back only. My day: the day switch shows on Today only. Ask: the example chips go once a page asks for quiet.
- Assessments: Class only when the grade has two or more, Subject and Week behind More filters, and the Levels column narrower so Next fits on a 1360 laptop.
- `/fees/care` with no tab in the address opens on Payments to check when one waits, else on Bookings (one press fewer for "who has booked"); the tab links always name their tab.
- A phone's My jobs scrolled sideways: the hidden word in the last drawing of the count strip stuck out; `.b-cue` now holds its own words in.
- Tests that read tags now read the dropdown: u3-marking, u77, u94; u60 and u73 read the title Staff; u240 reads Add a note; `tests/grades.ts` says which grade is on whichever way it is drawn (u3, u175, u213).
- Found by the whole nightly suite, run on this branch's parent, and fixed here: Documents dropped off an educator's menu on a window under 760 px; `seen-in-class.tsx` named a child's states in quotes; the menu's lines were 40 px tall on a window under 940 px, now only under 880; u51 pressed Assessments' week outside More filters; u76 read a child's old address and u94 did not know the Leave tab.
- Not done: the week timetable (each lesson is a thing to press), Notices (its grade buttons are the audience), the question bank and the curriculum sign-off stay over the limit; ADR 0295 says why for the first and the third.
