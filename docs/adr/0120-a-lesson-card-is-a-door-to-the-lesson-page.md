# 0120 — A lesson card is a door to the lesson page (Do, then Mark)

Date: 2026-11-30. Status: accepted (Nimish, in chat: "Yes, that shape").
Goal: none yet; the planning session adds it to PROJECT.md. Number 0118 is used on two branches and 0119 on plan/learning-map.

## Decision
1. A lesson card on My Day and a block in the Timetable's Day view open `/period/[id]`. Week and Fortnight keep their panel.
2. `/period/[id]` runs in the order of the work: Do (steps, materials), Mark (the child grid), then Rubric, History, Materials as tabs.
3. A lesson with no activity says so on its card or block.

## Context
Nimish said yes before the live check. The check (docs/loop/notes/my-day-navigation-2026-11-30.md) corrected some of the reasons given
but not the shape: My Day's opened card has no link to the lesson, and 4 of 13 cards open to nothing.

## Consequences
- S2-my-day, S3-period and S6-timetable are redrawn, which voids their approvals; Nimish approves each again before frontend code.
- CP-69's "opens in place" is superseded for lessons. The door cannot help a lesson with no activity: the K1 data gap is separate.
