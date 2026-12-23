# Handoff: the simpler menu (23 Dec 2026)

- Asked: Nimish, 23 Dec: "do everything right to get this score to 100", "yes make all change and get them live". ADR 0293; the measures are the Reach and Newcomer numbers of `docs/ux/nav`.
- `lib/menu.ts` holds it all: a page of a line may need a right of its own (`needs`), light on other paths (`also`), or not be a tab (`tab: false`). `tabsOf(line, rights)` is the tab row, `newFor(job)` the New list.
- `components/line-tabs.tsx` draws the row in the layouts of /fees, /money (founders), /setup/finance, /setup/staff, /setup/roles and /staff.
- `lib/use-new.ts`: a window that its button opens, and so does `?new=job`, `chat` or `event`. Closing it takes the word out of the address.
- `/new/note` is the same form as My day's window (`NoteForm`).
- `components/frame/use-pop.ts` replaces the open and close code that the person's menu and the bell each had.
- Events with no event had two New event buttons; the empty page now points to the one at the top.
- Proof: `u293-new-money-staff.spec.ts` (new), `u171-rail.spec.ts` and the specs that name the lines. Looked at on 1366×640 to 1440×900 and 390 px.
- Not done: School setup still lists Staff, Fees and Finance setup among its doors. They open the same pages, so nothing is wrong; the list is shorter once the crowded pages are done.
