# The list of families points to the page (3 Jan 2027)
- Nimish, 2 Jan, card "Build all, families first": "Lists only point to that page." ADR 0336, after ADR 0335 (#1911).
- `setup/families/waits.ts` = what waits with every family (bulk reads); shared rules in `[id]/story.ts` (`cameBefore`, `formWaits`, `receiptsToSend`). Change a rule there, never in one place alone.
- `next-family.tsx`: the filtered list is kept in sessionStorage (`cs.families`, ids only); Previous / Next family on the family's page.
- Gone: `reminders.tsx`, `components/print-chosen.tsx`, the tags "Daycare or clubs" and "Child not in record" (its address lands on Detail missing).
- `openTickets` leaves out a request whose ticket is closed, as the page does.
- u252 (1) read a list ADR 0334 removed; it now reads Open now.
- Checked locally: u334, u145, u252, u308, u229; the list against the page for 41 made-up families, no difference; the jobs walk.
- Next: Money's rows open the family's page; the Fees window, full account, Remind and receipts pages go.
