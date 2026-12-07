# 0149 — A misread is fixed by typing over the system's reading, on every row not signed off (amends ADR 0137 point 4 and ADR 0138)

Date: 2026-12-07
Goal: none — a screen change, proved by browser test u153 and the updated u135, u136, u137 and u141 when built.
Status: accepted (Nimish, 7 Dec 2026, on the live Check page: "How does a teacher correct the reading if the system has not read it
right?"; then "i have another idea; the system read column itself can be editable, if a teacher changes the system input - then we know
system read it wrong - just solve for this in the easieest way for educators". Shown drawing S22 R6 (v2: no new button), he answered
"go ahead and do it asap and get it live".)

## Context

Since ADR 0137 the System read box of a row that waits could be typed over, and Enter saved it, but nothing on the page said so: Nimish
saw only Reading correct and Blank. A row the system settled had its box shut; it opened only from ⋯ › Change the reading. A first
drawing (v1) added a ✎ Fix button to every row. Nimish chose the box itself instead.

## Decision

1. **The System read box is the correction.** On every number's row that is not signed off, the rows that wait and the rows the system
   settled alike, the box can be typed in straight away. It looks like a box to type in (a field with a ✎ at its right edge), and the
   column's heading reads "System read · type to fix". No new button. A settled row's ⋯ keeps only Blank; Change the reading goes.
2. **Typing is the whole act.** Enter, or leaving the box, saves what was typed as what the child wrote; the engine marks it (code
   computes every number). Enter goes on to the next row's box, as today. Esc puts back what the box held before the typing and saves
   nothing.
3. **A typed reading that differs from the system's own reading is a misread**, said under Result: a Misread tag and "system read 81,
   you typed 18" ("system read nothing" where it read nothing; "you said blank" for Blank). It replaces "you changed 81 to 18". The same
   number as the system's is "you confirmed 81", not a misread. Nothing new is stored for it: the correction is already a new
   `read_correction` row beside the reader's untouched `raw_read` (append-only, `marking.correct`), so `model_read` against `human_read`
   is the record of the misread, and the reader's trust already counts it (the kind's standing, ADR 0032; the reason's, ADR 0137).
4. **A signed-off paper stays shut**: ⋯ › Correct this answer opens a row's box, as before, and writes new evidence (Claude's
   recommendation, shown on R6d and accepted with the drawing). An open box on every signed-off paper would invite stray edits to
   results already counted for the child.

## Consequences

- No schema, engine or server change: `tellWritten` already takes a typed reading of any answer not signed off, with the same
  whose-page, stale-page and permission checks.
- A settled answer can now be changed by a stray keystroke and a click away. The guards: nothing is saved on a settled row until
  something is typed in its box (Enter in an untouched settled box only goes on to the next row, so walking the rows writes no
  confirmations the person did not make), Esc puts the box back before anything is saved, and a saved change says Misread on its row.
- Not decided here: showing a misread on the page after it is reloaded (today the line shows on the page where it was typed; the
  database keeps it), and a list of misreads for whoever owns the reader.
- S22's approval is void until Nimish approves the drawing with R6 (`loop approve S22-check-answers`).
