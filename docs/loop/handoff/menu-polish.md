# Handoff: menu polish (page check 174 to 178, and 56)

Branch `plan/menu-polish`, after the new menu (#1871) and Money (#1876). Small fixes from the page check of the live menu. Nothing about rights, money or data changed.

## Done
- 174: one order at the top of every page: shared tabs, title, own tabs. `Screen` has a `tabs` slot (Attendance, Staff leave and cover, Events, Playbooks, Duties); below 1200 px a page that is itself a tab leaves out Back and the path (`data-at-tab`, `.b-path` in blocks.css).
- 175: Money stands under a hairline in the menu and in More (`data-unsaid`).
- 176: More holds School setup (for whoever has it), Documents and Help, and is lit on them.
- 177: "School setup" everywhere; the leave page's title is its tab's name for whoever decides.
- 178: Sign out is drawn like the lines above it.
- 56: "What changed lately" is a line of School setup's last card, not a lone link under the cards.
- Families (found by the staging sweep on masked data): a missing detail's tag says what is missing; whose it is is in its hover. "<long name>: no class for 2027-28" ran out of its cell.
- Attendance overview (found by `u190` on a used test database): picking "Everyone to watch" dropped the dates and the class chosen above, so the list and the tiles changed to the whole year. The tag now keeps them; `u190` checks it.
- Profit and loss, Money out: while a month's salaries are missing, a profit (and the total spent) shows no change and no share of income. It said "+3,86,990" in green for a month nobody had entered the salaries of. The tiles already kept to this; both now read one definition (`paid` in profit/over-time.ts).

## Tests changed, and why
`u171-rail` and `u74-timetable` looked for the person's-menu link "Setup"; its name is now "School setup" (ADR 0321, point 9).

## Next
Nothing left over here. The page check's other findings are in the project's own list.
