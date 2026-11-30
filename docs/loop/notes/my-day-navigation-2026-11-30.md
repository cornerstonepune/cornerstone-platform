# My Day / Timetable to the lesson: what is wrong (30 Nov 2026, corrected)

Replaces the first version (commit 08296a96d on plan/science-resources), which was written from code only and had errors, listed below.
Checked live, signed in to console.cornerstoneschool.in as Nimish, desktop width, Mon 30 Nov, 13 My Day cards. Counts: cornerstone-cloud.

## Measured
1. All 13 cards react. First click 3.5 s, the rest 0.7 to 1.1 s; nothing shows meanwhile (the address changes by query only).
2. 4 of 13 open to nothing at all (cards 2, 3, 5, 13: Reading time, two K1 blocks named only by their time, Memory Drawing K2).
3. The other 9 open a box with 0 links and 0 buttons, starting at 628 px of a 745 px window, below both rows: mostly off screen.
4. Timetable Day view: a block opens the side panel in 0.6 s. It has tabs Activity, Children, Materials, History and "Open full page",
   which goes to /period/[id]. The Children tab holds the marking form only for a person who may mark that class.
5. K1 (one class, Gurukul A), 30 Nov to 4 Dec: 25 lessons, 12 with an activity, 13 without. Of the 13, 10 are Sports Day Practice; the
   others are Extracurricular Art, Routine of the month, Music (Guest). All 12 activities have all four level words.
6. K1, 7 to 11 Dec: 0 lessons in the database. K2 has 26 that week.

## Errors in the first version
- "The site redirects to a sign-in page": untrue, the page was signed in and was not looked at.
- "The Timetable panel is read-only; its only link to /period is in Time by subject": untrue, see 4.
- "Most F.N 10 activities have no rubric words": stale, ADR 0111 signed them off on 24 Nov.
- "prototypes/ is Nimish's untracked folder": untrue, another session built it (science prototype).

## Not checked
Phone width; an educator's own sign-in (Nimish is not an assigned marker, so the recording section did not draw); a save of marks.

## Draft tickets (not filed)
- T-a: My Day cards link to /period/[id]; the in-place preview goes.
- T-b: Timetable Day blocks link to /period/[id]; Week and Fortnight keep the panel.
- T-c: /period/[id] in the order Do, Mark, then tabs.
- T-d: "no activity" chip on cards and blocks; a K1 block named by its time shows the planner's words.
