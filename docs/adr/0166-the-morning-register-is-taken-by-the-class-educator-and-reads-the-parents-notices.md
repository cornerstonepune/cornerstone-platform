# 0166 — The morning register is taken by the class educator and reads the parents' absence notices

Date: 2026-12-07
Status: PROPOSED (drawn unattended on 7 Dec night by the "next slices" thread at the coordinator's request; Nimish
approves by `loop approve SO-register` and answers the open questions below).
Goal: none — the sentences proposed for `scoreboard.json` are in "Sentences" below; each goes in when Nimish agrees it.

## Context
goal-plan.md (4 Dec, wave 2, goal 4 "The day") set the target "register taken for every child on 10 school days in a
row"; today the only attendance is the school's report, loaded by hand (`attendance`, CP-42), last on 6 Nov. The parent
desk (ADR 0147) now takes absence notices from parents (`pii.parent_request`, kind `absence`, with dates), but nothing
reads them on the day. The gap that matters most is safety: a child who is not in school and whose parent has not said
why.

## Decision
1. **A new table `register_mark`**: one mark (here, away, late) a person makes for a child on a day, with who and when.
   Never edited (statement trigger): a change is a new mark and the newest is the day's mark. A class with no mark that
   day has not taken its register.
2. **"Told" is read, never stored**: a parent's absence notice whose dates cover the day. A notice that arrives after
   the register still turns "away, not told" into "told". The educator's phone shows the notice before the register.
3. **One door writes** (`register_save`): only children enrolled in that class that day; never a future day; an
   educator changes today's register only, the office any past day. One door reads (`pii.register_day`): the day for
   some or every class, with the parent's words, each read logged.
4. **One screen by role**, `/children/register` (drawing `SO-register`): the class educator sees their class on a phone
   (everyone starts as here; a parent's notice starts as away with its words); the coordinator and the office see
   every class on a laptop, "away, not told" first, with a WhatsApp button that opens wa.me with a short message
   written. Nothing is sent by the system. A child is never coloured red: the red is on the work (a register not taken).
5. **The attendance report stays as it is.** Nothing here reads or writes `attendance`. Whether the register replaces
   the report is open (item 3 below).
6. **Access** as attendance: kind `children`, keyed by child (the class's staff and the coordinators).

## Open questions
1. The times: drawn 9:30 to take the register and 11:00 for the office to check. They are settings for the page.
2. Daycare-only children (no class) have no register here. Should daycare keep its own?
3. Once the register is in daily use, does the gate report stop being loaded, or do both stay (report for in and out
   times, register for the day's mark)?
4. Holidays and Saturdays: drawn as "no class to take today" when the timetable has the day blocked. No school calendar
   table exists; until one does, the page offers the register on any weekday.
5. Who in the office checks "away, not told"; does a message also go to the coordinator's WhatsApp? (Drawn: no.)

## Sentences (proposed for scoreboard.json, slice `the-day`)
- Each class's register is taken on the day by its class educator: every enrolled child marked here, away or late.
- A child whose parent sent an absence covering the day shows as away with the parent's words.
- The office sees every child who is away and whose parent has not told the school, the same morning.
- A mark is never changed: a correction is a new mark, and who marked and when is kept.

## Why
One table and two functions; the parent's notice is reused, not copied. Hidden tests
(`tests/holdout/test_register_hidden.py`, 9 red before, 9 green after) hold the class and day rules, told/not told,
the history, the past-day rule, the logging and that the attendance report is untouched.
