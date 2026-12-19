# Handoff: today-b2 (19 Dec 2026)

- What: ADR 0263, batch B2 of the "Console by role" map. `/my-day` opens on Today: Now and next (P-numbers from `period`,
  non-fixed periods counted per grade and version), Due today (check in, attendance not finished, parent questions with who replies),
  My class (away today; children with an open red note or notes to support in 6 weeks, counts read through `observations_of`),
  My jobs (Work tasks, when `work.on` holds the person), then the day's lessons. "Note about a child" = ADR 0240's window with a
  child picker (no photos: said in the window). Leaders: four figures (children in today, parent questions late, notes left
  unconfirmed, lessons not done last week). Tabs: Today / My jobs (was On me) / Waiting on you / Notes; Today is always the default.
- Removed: the step strip and the Attendance / Parents / Assess boxes (their actions are rows on Today; Make stays on Assessments).
- Files: app/(app)/my-day/{page,today,note-button,day-flow,day-tabs,on-me}.tsx, lib/today-educator.ts, lib/day-flow.ts (kids),
  components/day-flow.css, growth/[id]/observe.tsx (exports its fields).
- Proof: tests/u263-today.spec.ts (4), u239 + u260 updated in the plan commit, u82/u107 pass. Locally u13 #1 and u43 "no action
  off-screen" fail on main too (not this change).
- No migration. Title "My day" stays (B1 keeps it). Shots: /mnt/project-files/today-b2/.
- Review round (fresh reviewer, 19 Dec): fixed. My class and the note picker keep only children in the person's `learning` reach
  (`reachable`, same rule as `observations_of`); "you reply" only on the person's own Today ("class educators reply" for leaders);
  amber "Today" only when a reply is due today; the four figures only for whole-school readers (`schoolVersion`); u263 deletes its lesson.
- Open: Today's figures for the office (fees due this week) are not built: the office has no My day (it lands on Attendance).
