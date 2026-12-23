# Handoff: My jobs on My day never shows a count above an empty box (23 Dec 2026)

- Found while photographing the daily pages: a founder with 17 parent questions and no task saw "My jobs 17" above an empty box. The count holds parent questions, papers and notes; the box lists tasks only.
- Now the box says "No task for you. 17 other jobs are under All my jobs." (`app/(app)/my-day/today.tsx`). What is counted and what is listed did not change.
- Test: `u263` 5, nightly (the core budget is full).
