# ADR 0246: A late ticket's reminders stop after a set number and keep school hours

Status: accepted (Nimish, 17 Dec 2026 02:54 IST, thread "Audit every screen as each role": "WHERE IS THIS COMING FROM ...
I THINK I AM RECEIVING A LOT OF THESE"; fix asked for by the coordinator the same minute)
Goal: none — proved by packages/engine/tests/test_ticket_escalate.py
Screens: none (Setup › Tickets gains one column and one field on the existing editor)

## Context
ADR 0233 gave each level a `repeat_minutes` and no end: a forgotten ticket reminded for ever. Steps were counted in wall
minutes even on a 'school' level, so a Normal ticket emailed at 22:00 and 02:00. On 16 Dec four test chats (12-16 Dec, the
old test number) emailed the four coordinator-grant holders every 4 hours; before email was set up the same loop wrote
"Email alerts are off" into each ticket's story 15 times.

## Decision
1. `ticket_level.max_reminders` (1-20, a row the school edits): the most alerts one deadline sends. Seeded Urgent 4, High 3,
   Normal 2, Low 1. A new school's seeded levels get the same values by a before-insert trigger.
2. A 'school' level counts lateness for its reminders in school minutes only (`clock.open_minutes`): a night, a weekend or
   a closed day adds none. 'always' (Urgent) is unchanged.
3. Unchanged: one alert per step, steps passed while the engine was off are recorded without email, a reply starts again
   from step 1.

## Rejected
- A daily digest instead of reminders: a second channel to build; a cap is enough for a school of ~140 children.
- Stopping the loop by closing the test tickets only: the next forgotten ticket would do the same.
