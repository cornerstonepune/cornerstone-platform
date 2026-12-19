# ADR 0263: Today follows the teaching day

Status: accepted (Nimish, 19 Dec 2026, OK on the "Console by role" map, https://claude.ai/artifact/32Bo1WGREdRXyXjfjdEmrk, batch B2)
Goal: none — proved by apps/web/tests/u263-today.spec.ts
Screens: SO-today (waived SO drawing)

## Context
My day (ADR 0239) opened on a strip of five steps (Check in, Lessons, Attendance, Parents, Assess) and the lessons filled the left; a
first-time educator in the map's council review could not say what to do first. The map's rule: Today is one scroll in the order of the
day: the period now and next, what is due today, my class, my jobs, with a button to note what a child did.

## Decision
1. The default view of `/my-day` is Today: Now and next (periods as P1, P2: a grade's non-fixed periods counted in time order, the clock
   beside it), Due today (check in, attendance not finished, parent questions saying who replies: "you reply" for a class question,
   else the owning role), My class (who is away today; children with a red note still open or notes to support in the last six weeks,
   as counts, never the words), My jobs (Work tasks, when Work is open to the person). Then her lessons for the day, full width.
2. Every row is a short title, one detail line and one button. Colours: red late, amber needs you today, green done, clay the main
   action; each with a word.
3. "Note about a child" opens ADR 0240's observation window from Today with the child picked first from her classes; the same server
   action and database door. Photos are not kept yet (no photo store for notes) and the window says so.
4. A leader (the school view of My day, or the setup right) also sees four school figures, each a count with its noun: children in
   today (the attendance file), parent questions late, voice notes left unconfirmed, lessons not done last week. Every read goes
   through an existing door (red notes through `observations_of`, ADR 0240): no new table, function or migration.
5. Words: the tab is "Today" (was Lessons) and "My jobs" (was On me). Today is always the default; My jobs is no longer the default
   tab when a task is open, because its jobs are on Today. The step strip and the Attendance / Parents / Assess step boxes are removed:
   their actions are rows on Today, and making assessments lives on Assessments.

## Consequences
The page title stays "My day" until the menu line is renamed (batch B1 owns the menu and its tests).
