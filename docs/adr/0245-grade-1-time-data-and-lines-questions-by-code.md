# ADR 0245: Grade 1 time, data and length questions, drawn and marked by code

Status: accepted (Nimish, 16 Dec 2026, thread "Build geometry question banks for G2 and G3": the G1 December evaluation's
topics added to the same exercise, Time, Statistics (tally charts and Carroll diagrams), Drawing and measuring lines; his OK
to build and put live with no paid model, ADR 0244, covers it)
Goal: none — proved by packages/engine/tests/test_geometry_bank.py
Screens: none (printed papers only)

## Context
The G1 teacher's sample questions came in three levels. Checked against Cambridge 0096 Stage 1: hour and half hour only
(1Gt.03); calendars (2Gt.03), tally charts (2Ss.02) and measuring and drawing lines in cm (2Gg.03, 2Gg.04) are Stage 2. The
school's own G1 plan teaches tallies in fives (LO-G1-0037), cm with a ruler (LO-G1-0027) and finding a date (LO-G1-0035).

## Decision
1. Nine skills (R69–R77), one per school objective: LO-G1-0031 days and months, 0033 clock, 0034 parts of the day, 0035
   calendar, 0037 tallies, 0040 Carroll diagrams, 0076 reading a pictogram, 0025 longer / shorter, 0027 measuring in cm.
2. Pictures by code (`assess/g1_pictures.py`): clock, month calendar (true month lengths), ruler under a line, lines,
   tally marks, shapes, pictogram, Carroll diagram (two yes/no features, shaded / not shaded so it prints in black and white).
3. Questions by code (`assess/g1_kinds.py`), format `figure`, in the same registry (`geometry_kinds.SETS`); 16 named mistakes.
4. Kept to the school's G1 plan and Stage 1: no quarter past / to, no calendar sums beyond one week, whole cm only.

## Rejected
- The teacher's "Carroll diagrams" as one-feature count tables: that is a table, not a Carroll diagram.
