# My Day / Timetable → lesson: why the cards don't lead anywhere (30 Nov 2026)

Nimish's report: on My Day, lesson cards sometimes don't react to a click, sometimes open, and when they open they show
a flat list of steps with nothing to do. From the Timetable's day view a period should open the lesson's activity and let
the educator fill the rubric. Read from code (not yet reproduced on the live site: it now redirects to
console.cornerstoneschool.in and the session was not signed in).

## What the code does today
1. **My Day lesson rows are "open in place" links, not doors.** `my-day/my-day-lessons.tsx` makes every row a link to
   `/my-day?open=lesson:<id>` with `scroll:false`. That is a full server re-render of the whole My Day page (lessons +
   tasks + finished + lessonView) before anything changes on screen. On a slow read the click looks dead.
2. **"Opens for some, not for others" is `Prep` returning null.** `Prep` draws only objective / steps / materials / rubric
   that have words. A lesson with no activity, or an activity with empty words (most F.N 10 K1 activities had 0 of 4 level
   words on 24 Nov, ADR 0109), draws nothing at all: the row highlights and nothing appears.
3. **My Day never links to the lesson page.** `Prep` has no link to `/period/[id]` (S3). The marking grid (`ChildLevels`),
   Type the marks, Add a photo and the Rubric tab all live only on `/period/[id]`. From My Day an educator cannot reach them.
4. **Timetable day view opens a panel, not the lesson.** `fortnight-grid.tsx` blocks open `lessonPanel` (read-only
   activity, "How to mark" words, LessonForm only when `mine && rolls.length && voice`). The link to `/period/<id>` exists
   only inside the Time-by-subject view. So neither entry point lands on the place where marking happens.
5. Data: whether every K1 Gurukul lesson in the next two weeks has an activity was not checked (needs a read of
   `session` ↔ `activity` on cornerstone-cloud `ruznbyngtfjsaymuylhm`). ADR 0109 lists six F.N 10 lessons with no activity.

## Proposed shape (needs Nimish's yes before wireframes change; editing S2/S3/S6 voids their approval)
- A lesson row on My Day and a period block on the Timetable day view are **doors to `/period/[id]`**. One click, one page.
  The in-place preview goes (or stays only behind a disclosure chevron).
- `/period/[id]` becomes the educator's one lesson screen, ordered by what she does: (1) **Do**: the activity's steps and
  materials as the top panel, (2) **Mark**: the child grid against the rubric directly under it, the primary action, (3)
  Rubric / History / Materials as tabs. "Back to Today" stays.
- A lesson with no activity says so on the card itself (dashed chip "no activity"), so the click never leads to nothing.
- Every click shows the loading shape at once (`loading.tsx` exists for route changes; the in-place `?open=` path
  bypasses it, one more reason to make rows real page links).

## Tickets (draft, not yet filed)
- T-a: My Day rows link to `/period/[id]`; drop `?open=lesson:` path; CP-69 spec + S2 wireframe update.
- T-b: Timetable day-view blocks link to `/period/[id]` (keep the panel for week/fortnight); S6 update.
- T-c: `/period/[id]`: reorder to Do → Mark → tabs; mark grid is the primary action; S3 update.
- T-d: "no activity" chip on My Day rows + Timetable blocks; data check that F.N 10/11 K1 lessons all have an activity.
