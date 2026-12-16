# ADR 0239: My day runs as the teacher's day, with a check-in on the school Wi-Fi

Status: accepted (Nimish, 16 Dec 2026: "this page should essentially operate exactly as the day would go ... a teacher comes,
so the first thing is she has to mark her own attendance"; then on the check-in card: "once the system recognizes [the school
Wi-Fi], it just pops up saying that you are in, just confirm ... in case if they are not on the school Wi-Fi ... at least they
have an option to do that")
Goal: none — proved by apps/web/tests/u239-day-flow.spec.ts and apps/web/tests/u107-my-day.spec.ts
Screens: SO-ux-kit (waived SO drawing; the phone mock is /mnt/project-files/today-flow/ in the project)

## Context
My day was a table of lessons beside counts. Most teachers have only a phone. The day has an order (arrive, teach, take the
register, answer parents, assess) and the page did not follow it. Staff arrival was recorded nowhere.

## Decision
1. **My day's first tab is the day in order** (today only; another day is its lessons): a strip of steps that turn green, then
   Check in, Your day (the lessons as a timeline, the lesson running marked Now; each opens its plan and materials in place and
   its record, where the rubric per child and the notes already live, on the lesson's page), Attendance (each of her classes:
   marked of total, what parents told us, Take attendance), Parents waiting on you (her open unanswered tickets, late and
   higher levels first), Assess what you taught (maths opens the class's home assessments for the week; a subject with no
   question bank says so and offers nothing). One column, tap-sized; the same page on a laptop.
2. **Check-in.** A web page cannot read a Wi-Fi network's name or run in the background, so no pop-up can fire on arrival.
   Phones on the school's Wi-Fi reach the site from the school's internet address: on the first open of the day from it, a
   dialog asks "You're at school?" and one tap checks in (`wifi`). Anywhere else Check in is a button (`button`), so a teacher
   on mobile data still checks in. The school's addresses are the config row `staff.school_networks`; a person holding `setup`
   adds the one they are on with "This is the school's Wi-Fi". A phone on mobile data inside the school is not asked.
3. **Table** `staff_checkin`: one row per person per school day (time, how). The site writes it only through
   `staff_check_in`, the signed-in person's own; a second tap keeps the first time. No location is stored.
4. **No new table for rubric or commentary**: the lesson page already records each child's level on the activity's rubric and
   the lesson's notes; My day links to it.

## Rejected
- Background geofence or Wi-Fi detection: not possible in a browser; a native app is a second codebase.
- Location on every check-in: a phone's permission prompt each morning; the school address is enough for a check, and the
  button remains for the rest.
