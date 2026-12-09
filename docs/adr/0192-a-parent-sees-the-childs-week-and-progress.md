# 0192 — A parent sees the child's week and progress

Date: 2026-12-08
Goal: none yet — checked when a pilot family sees their child's timetable and this month's attendance on live.
Status: ACCEPTED (Nimish, 2026-12-08: parents look for "how the progress of the child is" and "what is the timetable";
five-tab drawing approved "parent console is good to go")
Builds on ADR 0190 (frame), ADR 0166 (morning register), ADR 0145 (parent reads through pii.parent_* functions).

## Decision
1. **Timetable tab**: the child's class's week as the live timetable shows it, one day at a time, plain subject words with
   the school's subject colours.
2. **Progress tab**: this month's attendance (days in, late, away, a strip of the marks, the year's %), then learning
   notes the educator approved and sent. No scores, no ranks; green and amber only.
3. **A parent reads through two new `pii.parent_*` functions** that first check the child is theirs. One day's mark is
   the newest register mark, else the school's attendance report (class programmes, never daycare rows).
4. **Tabs keep the shown child** (`?child=`).

## Consequences
- Add-only migration: functions only, no table. Live migration needs Nimish's go.
- Learning stays near-empty until educators approve and send notes (assessment notes, #1251); the card says so.
