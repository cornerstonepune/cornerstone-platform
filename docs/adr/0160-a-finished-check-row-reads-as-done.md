# 0160 — A finished Check row reads as done

Date: 2026-12-07
Goal: none — a screen change, proved by the updated browser tests of S22 (u141, u153) when built.
Status: proposed (S22 R8; awaits Nimish's OK and `loop approve S22-check-answers`)

## Context
On the live Check page (R6, ADR 0149) Nimish typed 6300 over a misread 300 on row 2b and could not tell whether he was done.
After the save, the row showed a green "Right" beside a red "Misread", the line "system read 300, you …" was cut off, and the
pressed "Reading correct" button turned dark, so it looked like the next thing to press. His words: "what am I supposed to do?
… This UX is a little confusing still." The save had worked; the screen did not say so.

## Decision
1. A finished row (a reading typed and saved, or Reading correct pressed) shows one verdict, its Result chip. The line under
   it says what the educator did, in full, and wraps: "Fixed by you: 6300. The system read 300." or "You confirmed 1716."
2. No red Misread tag on a finished row. Red means the educator is needed now. The misread stays evidence (read_correction keeps
   model_read) and still counts against the reader's trust, as ADR 0149 says.
3. A finished row's Action is "✓ Done" plus ⋯ (Blank), never a pressed button. Rows that wait keep Reading correct and Blank.
4. No Undo button: the box is the undo. Typing the system's own number back says "You confirmed 300".
5. Saving is unchanged: Enter or leaving the box saves; while unsaved the box says "Enter saves · Esc puts back …".

## Consequences
S22's approval is void until Nimish runs `loop approve S22-check-answers`. One web ticket (check-table, check-rows); tests that
expect the Misread tag or the pressed Reading correct button on a finished row change on the seed branch.
