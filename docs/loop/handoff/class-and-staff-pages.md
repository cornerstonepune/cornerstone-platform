# Handoff: class, staff and test, each from its own page (23 Dec 2026)

- Asked: Nimish, 23 Dec: "do everything right to get this score to 100", "yes make all change and get them live". ADR 0292; the measure is the Own page number of `docs/ux/nav`.
- `components/more-about.tsx` is the one row of links to the rest of a thing (child, class, staff). It asks `rightOf` and draws only what the person may open.
- Class: titled with the class's name on all three views; `components/children/class-about.tsx` has Attendance, Timetable, Tests, Message the parents and who teaches it.
- Notices takes `?class=<id>`. A class alone in its grade: the grade is picked, on the Home page. A class that shares its grade: Email, for it alone, because a Home page notice goes to the whole grade. A class with no family on record says the notice would go to the whole school.
- Staff window: Message, Give a job, Start a 1:1, Timetable, Pay (founders), a Leave tab (whoever decides leave). None of the first three on your own window.
- Test: "Sign 3 notes to parents" beside the class report.
- Proof: `u292-class-and-staff-own-page.spec.ts`, and the specs of the class, staff, leave, notices and child pages on a local copy. Looked at on 1360 and 390 px.
- Not done: the staff window's tabs "Classes and roles" and "Roles" say nearly the same thing, and at 320 px the tab row is cut. It goes with the calmer Staff page.
