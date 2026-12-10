# 2026-12-10 B1 round 2: live sweep gaps on the teaching day pages

From the 1440 live sweep: My day 4.6 screens with tall rows; Timetable 21 fills and 8 cut labels; Build and Rules drawn as cards, Rules 8.7 screens; Delayed 4.3 screens; Make two lists, cut off, title not the menu's; Notes title not the menu's; /make/custom 404.

Fixed: tabs on My day (one table per view, stages capped with Show all), the `.b-kitem .b-kact` height leak, Rules as kind tags over one table with fixed slots grouped, Build as one table, Make one table per tag titled Assessments, Notes titled My day with state tags, the `.b-act` class collision in the fortnight grid, Delayed ledger folded, /make/custom redirect.

Local sweep 12/12 at both widths except Make at 390 (test-data length). Live re-measure pending (speed thread). Details: docs/loop/handoff/ux-b1-teaching-day.md.

## Live re-measure after PR 1482 (10 Dec, ~15:40 UTC, probe v2.3, one page at a time)

| Page | 1440 | 390 |
|---|---|---|
| /my-day | 11 (one row 54 px: "Rhymes and dance" wraps in a 10rem Subject column) | 12 |
| /my-day?show=work | 12 | 11 (counts "58 class papers" past the phone card) |
| /notes | 12 | 12 |
| /make | 12 | 12 |
| /timetable | 10 (21 fill colours; 1.6 screens without a heading) | 12 |
| /timetable/build | 12 | 12 |
| /timetable/rules (period, fixed, history) | 12 | 12 |
| /timetable/delayed | 10 (40 rows at 54 px; 3.9 screens) | 11 (9.9 screens) |

Follow-up: Subject column 13rem; phone-card counts wrap (`table.list td .b-progress`); Delayed = Day tags with counts,
"When" column (day + period, a period named by its times is not given its start again), 15 rows then "Show all".
Timetable left open: 8 subjects x (card tint + Lessons-by-subject bar) + 4 state tags + the primary button = 21 fills; the
week grid (14 periods) runs 1.6 screens with no heading. Needs a call on the probe (subject scheme like action kinds, a
grid with its day row) or on dropping the bar from the week view (u87 #141 pins it).
