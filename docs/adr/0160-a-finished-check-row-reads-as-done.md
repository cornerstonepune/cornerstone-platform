# 0160 — System read stays; the educator fixes only what is wrong (S22 R8)

Date: 2026-12-07
Goal: none — a screen change, proved by the updated browser tests of S22 (u135, u136, u137, u141, u153) when built.
Status: accepted (Nimish, 7 Dec 2026, 21:57 IST, on the drawing S22-R8-fixed-v2: "okay approved with the recommended change for blank,
continue to build and get it live"). Supersedes ADR 0149 items on the editable System read box and the Reading correct button, and ADR 0137's rule that a
guess takes one press of its own before sign-off (Nimish chose "sign-off confirms everything you left alone" over "unsure rows need a look").

## Context
On the live Check page (R6, ADR 0149) Nimish typed 6300 over a misread 300 and could not tell whether he was done: a green Right
beside a red Misread, a cut-off line, and a pressed Reading correct button that looked like the next thing to press. His model:
"if the system has misread something, then why do we need like reading correct again… System read, we do not let anyone edit…
the teacher puts in the value… you compare that, and you simply give that as a verdict. Blank should not be alongside again."

## Decision
1. System read is shown read-only. A new box, Fix reading, sits beside it, empty unless the educator types the number the child
   wrote. Enter or leaving the box saves; Esc puts it back. The saved fix is a read_correction, as today (model_read kept).
2. The Result is code's verdict on the fix if there is one, else on the system's reading. A fixed row says, in full and never cut,
   "You fixed it: the system read 300." No red Misread tag; the misread still counts against the reader's trust (ADR 0149).
3. A number's row has no Reading correct button and no Blank button. B in Fix reading says the child wrote nothing.
4. Sign-off stands behind every reading left alone (it is the educator's word on each). The one thing that holds sign-off is a box
   the system could not read at all ("could not read"): it needs a typed reading or B. A row the system was unsure of keeps an amber
   Unsure tag so the educator knows where to glance; it needs no click.
5. After sign-off Fix reading is shut; ⋯ › Correct this answer opens it (R6d, unchanged).
6. Answers marked by hand (a tick, a sentence) keep their Right / Wrong buttons. This is for numbers only.

## Consequences
One web ticket (check-table, check-rows, paper-checker). Tests that press Reading correct or type into the System read box move to
Fix reading and to sign-off. Sign-off now writes the educator's word for every unsaid row (the "All correct" path already does).
Risk, follow-up ticket: a guess confirmed only by sign-off is counted as the educator's word, so it raises the reader's earned trust
(ADR 0137) without anyone having looked at that row. The follow-up records such rows as confirmed at sign-off and leaves them out
of the trust count.
Not in this change: leaving a question out of the marks (Nimish, same day) — its own ADR and drawing.
