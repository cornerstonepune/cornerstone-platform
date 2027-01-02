# My day: one list (3 Jan 2027)
- Nimish, 2 Jan, card "Build all, families first": My day becomes one list. ADR 0339, after ADR 0338 (#1914).
- `my-day/needs.ts` words and orders every source into one shape (`Need`) and reads nothing; `needs-list.tsx` draws it; `page.tsx` reads. A new thing that needs someone is a builder there, never a box.
- Families' rows come from `familiesAsking()` (`setup/families/data.ts`) and `waitsOf` (`waits.ts`); `WAIT_TAGS` names the tags both lists use. `waitingForParents(month, null)` reads no name.
- Gone: `my-day-board.tsx`, `day-tabs.tsx`, `school-figures.tsx`, `my-jobs.tsx`, `on-me.tsx`, `components/lane-table.tsx`, `lib/day-counts.ts`, `lib/queries-week-note.ts`; figures `day.*` left `docs/figures.md`.
- `lib/ticket-words.ts` `saidClass`: a class as its chip ("Grade 2 Gurukul") from any way the record names it. A class in the address may be either.
- The three `layout` breaks of #1901 were the old board's class words; the chips do not wrap.
- Everyday jobs: `my-jobs` takes no press now, `job-give` one, `parent-note-sign` and an educator's `home-sheets` one.
- Left alone: `KanbanBoard` in `components/kanban-board.tsx` is drawn by no page (it was not before this either); the wireframes still show it.
- Next: a page for each staff member.
