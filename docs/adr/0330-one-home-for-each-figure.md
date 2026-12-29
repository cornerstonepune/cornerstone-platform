# 0330 · One home for each figure

29 December 2026. Status: accepted.
Goal: none — the check is `bin/prod-bar` line 17 on live and the role walk of every pull request.

## Why

Nimish, 29 Dec 2026: "no multiple definitions; clean mapping of all elements so that these kind of figure mismatches and inconsistencies dont exist",
fixed "not as band aids; but as structured, proper; well defined changes". The page check of that night found one figure said differently on two
pages again and again. Each time the cause was the same: the page worked the figure out for itself.

## Decided

1. **A figure several pages show is worked out once**, in a view or function of the database or in one read, and every page and the engine read that. `docs/figures.md` is the map.
2. Where two meanings were both reasonable, this one stands:
   - **A skill is one skill set at its weakest part.** Two parts of one set counted as two skills before (338 lines for 318 sets on live). Only skills taught in the child's class count.
   - **Attendance of a child is the school year so far**: days here out of days marked, one decimal. The child's page said the last 40 days before, as a whole number.
   - **A day has one mark**: the register's, else the attendance report's. Daycare is not a school day.
   - **An objective counts when it is taught**: not retired, not an event or a project. The Studio counted events before.
   - **A child is charged when a line of theirs stands.** A child whose every line was taken back was counted before.
   - **What is past due in another year is that year's own figure**, for every family. The tile counted only the families of the year on screen before.
   - **A tab's count is what waits with no filter on**, the same on My day and Notes.
   - **A closed day waits for no register.** The calendar decides; a gap in it before later days is a closed day.
   - **No class given is no class.** The staff list said "Every class" for a person given none. What they may see was always none (`staff_sees`).
3. **Checks, inside what already runs.** The role walk of every pull request and the live sweep compare the marked figures between pages; `bin/prod-bar` line 17 compares them in the database each night; `test_figures.py` stops a second definition. No new CI job.
4. A stored record that is wrong is listed for a person. A check never changes it.

## What it costs

A reader of a figure depends on its view, so changing a view's meaning changes every page at once. That is the point. The views store nothing.
