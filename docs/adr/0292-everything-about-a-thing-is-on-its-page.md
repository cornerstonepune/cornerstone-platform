# ADR 0292: What is done with a class, a member of staff or a test is on its own page

Status: accepted (Nimish, 23 Dec 2026: "do everything right to get this score to 100", and "yes make all change and get them live". The score is
docs/ux/nav; this is its Own page part, after the family (PRs 1821 and 1822) and the child, ADR 0291)
Goal: none, proved by apps/web/tests/u292-class-and-staff-own-page.spec.ts
Screens: SO-child-four-tabs

## Context
`docs/ux/nav/things.py` asks, for each thing in the school, whether what is done to it can be done from its own page. Before this work 22 of 44
could. A class's page led to none of its attendance, timetable, tests or parents, and did not say who teaches it. A member of staff's window could
change their roles and nothing else. A test's page did not lead to its last step, the notes to parents.

## Decision
1. **One quiet row of links under the title**, `components/more-about.tsx`: the rest of the thing, one press away. The child's page, the class's
   page and the staff window all draw it. A link the person's rights do not open is not drawn (`lib/page-rights.ts` says which right).
2. **A class's page is named after the class**, not "Class picture". On every view of it: Attendance, Timetable, Tests, Message the parents, and
   who teaches it.
3. **Message the parents** opens Notices with the class picked. A notice on the Home page goes to a whole grade, so a class that shares its grade
   starts on Email, which goes to that class alone. Nothing is sent by opening it; a founder still approves every email.
4. **A member of staff's window** has Message (their chat), Give a job (the My jobs form, starting on them), Start a 1:1, Timetable, Pay (founders)
   and a Leave tab for whoever decides leave.
5. **A test's page** leads to its notes to parents and says how many wait for a signature.

## Rejected
- Copying the register, the timetable or the leave form into each page: two places for one thing is what this work takes away. The page leads to the
  one place, already filtered to the thing.
- More tabs on the class's page: Picture, By topic and Matrix are three ways to see one answer; attendance and tests are other questions.
