# 0137 — A person checks only the readings the reader has not earned trust on, on one page (amends ADR 0029, ADR 0032)

Date: 2026-12-04
Goal: none yet — to be proved by engine tests of the rule and browser tests of the page when built.
Status: accepted (Nimish, 2026-12-04: educators "are saying it was better to do it on pen and paper"; "checking every
question shouldnt take more than 2-3 seconds"; "max 2 click process"; "statistically it makes no sense to put so many
questions for validation". Shown the table below and the cost of 1 misread in 56, and asked "Do you agree to the
98%-of-the-last-50 rule for sending fewer answers to a person?", he answered "Yes, use that rule". He approved the S22
drawing, states C1 to C7, the same day.)

## Context

ADR 0029 holds every wrong and every blank reading for a person; ADR 0032 holds a right one until its kind is trusted;
ADR 0133 lets a box reading equal to the key stand. On live, October to 4 December 2026, 1,040 of 1,283 answers waited for a
person (December: 84 of 112). Where a person then said what was written (`read_correction`), they changed the reader's reading:

| Why the answer waited | Person said | Changed | Share |
|---|---|---|---|
| read as right (not trusted yet, or spot-checked) | 183 | 0 | 0% |
| read as wrong, box reader, confidence 99 or more, ink in as many boxes as digits read | 56 | 1 | 1.8% |
| read as wrong, any other | 32 | 9 | 28% |
| read as blank | 53 | 12 | 23% (December: 0 of 10) |
| reader unsure (under the confidence floor) | 49 | 7 | 14% |
| ink in the box, no number or a different count | 63 | 11 | 17% |
| question not found, or numbers not split | 24 | 21 | 88% |

The page costs more than the rule: "Change" reloads the page for each answer, each save reloads it again, the picture does not
move to the question, the step that names a mistake looks required and is not, "Yes, the child wrote X" after "You said the
child wrote X" saves the same reading again (December: 1.89 saves per answer), and there is no way to accept a whole paper.

## Decision

1. **Trust is earned per reason, not only per kind.** Each reason the reader gives for holding an answer (the rows of the
   table above; the split of "read as wrong" is two reasons) has a standing: the share of its newest checked answers on
   which the person kept the reader's reading. A reason whose standing is at or above `marking.reason_gate` (seeded 0.98; 0.92 from the amendment below)
   over `marking.reason_window` answers (seeded, 50) no longer sends its answers to a person: the reading is marked by code and
   stands. Below it, the answers wait as now. The standing is recomputed from the rows; it is never a constant in code.
2. **A share of what the reader settles is still checked** (`marking.spot_check_rate`, the existing row, for every settled
   reading and not only right ones), so a reason that stops deserving trust loses it.
3. **On today's rows** this settles "read as wrong, confident, ink matches" (55 of 56) and keeps blanks, unsure readings,
   unclear ink and not-found with a person. Blanks pass when the rows say so, not when someone edits a rule.
4. **One page, one decision per paper** (S22). The picture and the table are side by side; the row in focus is outlined and
   brought into view on the picture. A row shows the child's writing cut out, the reading in a box a person may type over,
   and the mark code gives it. Rows that wait are shown first; settled rows are folded under one line. One button accepts
   every row as shown, signs the paper off and opens the next child's paper. A person never presses Right or Wrong for a
   digit answer: they say what was written, code marks it (rule: code computes every number).
5. **Naming a mistake leaves the checking path.** What code can name it names; what it cannot waits on a list of its own
   that no sign-off depends on.
6. **A paper held away does not hold its assessment back** (built separately, no rule of marking changes).

## Consequences

- A wrong reading the reader was sure of can be counted without a person having seen it: on the rows above, about 1 in 56
  such readings was a misread. The spot-check measures it from then on, and the row stays correctable on the page.
- `evidence_event` stays append-only: a later correction is a new row that supersedes.
- Blank, wrong and wrong-with-working stay three signals.
- S22's approval is void until Nimish approves the new drawing; S22 pull requests wait for it.
- Not decided here: lowering `marking.spot_check_rate`; ticks and sentences, which a person still reads.

## Amendment (2026-12-04): the gate is 0.92

On the live rows no reason had reached 0.98: "read as wrong, confident" stood at 47 of its newest 50, so every row still
went to a person. Nimish: "98 IS TOO HIGH; SUGGEST ME THE BEST COURSE OF ACTION TO MAKE THIS PROCESS EFFICIENT". Shown
that 0.92 frees only that reason and keeps blanks, unsure readings and not-found with a person, and asked "Should the
trust bar also drop from 98% to 92%?", he answered "Yes, use 92%". `marking.reason_gate` is seeded 0.92; the window (50),
the spot-check and the rule that a reason falling below the gate loses its trust are unchanged. On today's rows that is
about 3 misreads in 50 of those answers counted without a person; each stays correctable on the page.

## Amendment (2026-12-04): three buttons on every row (amends point 4)

Educators could not act on a row the reader had settled or read clearly. Nimish: "shouldnt there be an actionable here ?
just a drop down stating or a checkmark validating the action required on the question"; "ALL ACTIONS ARE AVAILABLE AT THE
CLICK, THAT WAS THE WHOLE INTENT"; "HAVE THE RIGHT COLOUR CODING ON 3 BUTTONS". Point 4's "a person never presses Right or
Wrong for a digit answer" is replaced by:

- Every row not signed off shows three buttons, Right, Wrong and Blank, always visible; the one the engine chose is filled.
  "Wrong, with working" stays where it exists today. A signed-off row stays behind "Correct this answer".
- On a digit answer, Right saves the right answer as what the child wrote and Wrong of a different reading saves that
  reading, so code still marks both. Wrong where the reading equals the right answer, or where there is no reading, is
  the person's own mark, stored as a person's mark like a tick or sentence row; the working the reader saw is kept.
- A doubted row still has no button filled and must be pressed; every press goes through the same whose-page, stale-page
  and permission checks as before.

## Amendment (2026-12-04, later): a person checks the reading; code gives the result (replaces "three buttons on every row")

Using the three buttons on a live paper, Nimish found Right and Wrong ambiguous: "What is right? Is the answer right? Or if
what the system has read, if that is right?" A press of Right on a number had saved the right answer (3504) as what the
child wrote (6672). He chose: "Rebuild it like this only … columns will be question, correct answer, keep that as a
separate column … child wrote, system read, result and action is fine … even certain things which are already corrected
by the system, just make sure that there are three dots, just in case if something is amiss, the educator can actually
change the system output also." So:

- A number's row asks one thing: is the system's reading what the child wrote? Columns: Q, Question, Correct answer,
  Child wrote (the cut-out), System read (a box a person may type over), Result, Action.
- Result is the engine's mark of the reading against the correct answer, shown, never pressed. A person never presses
  Right or Wrong for a number (point 4 as first accepted).
- Action on a row that waits: "Reading correct" (keeps the reading as what was written) or "Blank"; typing a different
  reading saves it and the engine marks it again. A row the system settled, or that is signed off, carries a "⋯" menu
  that opens the same: change the reading, or Blank (a signed-off row through "Correct this answer", as before).
- Ticks and sentences, which have no correct answer for code to compare, keep Right, Wrong and "Wrong, with working".
