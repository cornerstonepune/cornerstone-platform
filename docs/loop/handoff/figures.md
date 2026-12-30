# One home for each figure (ADR 0330, 29 Dec 2026)

- `docs/figures.md` is the map; the views are in migration 20270628090000. New shared figure: a line in the map, its name in `lib/figures.ts`, `figure(...)` on the element.
- Checks: `test_figures.py` (core), the role walk and live sweep (`figure-differs`), `bin/prod-bar` line 17.
- Left as it is on purpose: the class picture and a child's peek count registry skill areas, a different thing; Parents counts chats with no ticket too, so it can be above the bell.
- Unverified until live: the figures read against the live pages by a signed-in person.

## After the live comparison (30 Dec)
Live agreed on every figure compared but one: Fees said 125 families in its first line and 127 in its first tile and its list. Two families whose every fee
was taken back were still in the list. The list and tiles now follow the first line's rule, and the tile carries the `fees.families` mark, so the walk
compares the two. Classes on Attendance and Timetable now run in the school's grade order, not the alphabet of their codes.

## Transport against Fees (30 Dec)
Transport counts children on a route in a month; Fees counts every transport fee of the year. Both were right and read as a clash: eight children of 2026-27
hold one transport fee for the year, loaded from the fee sheet, and were never put on a route. Transport now says how many there are, what the fees come to,
and links to them in Fees. Putting them on a route is the office's: it would charge them by the month.

## Skills and answers of one child (30 Dec)
The class's topics counted a skill of two parts twice (one child read 5 secure there and 4 on their page): the class now counts each skill set once, from
`child_set_state`. The report card's bar left out answers on skills the class has not been taught (64 under a line of 69): it is now every signed-off answer,
says how many are on skills not taught yet, and both carry the `answers.signed` mark. Test: `u309-one-count-of-a-childs-skills.spec.ts`.
