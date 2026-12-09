# 0155 — The Check page's top is one card, and the answer table takes the width (S22 R7)

Date: 2026-12-07
Goal: none — a screen change, proved by the updated browser tests of S22 (u135, u137, u141, u153) when built.
Status: accepted (Nimish, 7 Dec 2026, on the live Check page after R6 shipped: "look at the top details of these assessments. It's
looking so shabby." Shown the draft S22-R7-tidy (a top card and a table that fits) on a decision card, he answered "ok".)

## Context

The built page drew section 1 as an eleven-line list of label and value (Child, Assessment, Sheet, QR, Scanned, Pages, This paper,
Signed off in this assessment), then a row "Paper 1 of 5 back" with its buttons, then a row "This child's other papers". The approved R1
had put those facts in one row; the build stacked them. Under it, the answer table kept its R5 column widths, so R6's heading "System
read · type to fix" broke over three lines and "Correct answer" was cut.

## Decision

1. **The top is one card** (R7a, R7b): first line the child's name, the roll as a quiet chip and the paper's state as a chip (✓ Signed
   off, or ◷ N wait for you); under it the assessment in words with links to the skill, the assessment and the child; at its right one
   pager, ← Previous · Paper N of M back · Next paper back →. A second, quiet line holds the scan facts: when scanned, pages, the sheet
   and whether its QR belongs here, how many papers back are signed off, and the child's other papers. Every fact of today's section 1
   stays; nothing is added.
2. **The numbered section headings go** ("1 · Paper details", "2 · The page as photographed", "3 · The answers"); each part keeps an
   accessible label. By skill and the sign-off bar are unchanged.
3. **The table takes the width.** Column headings never wrap or cut: "System read" on one line with "· type to fix" small under it;
   "Correct answer" whole. Widths follow from the words, not the other way round.
4. **Colours are the token names only** (ground, panel, ink, ink-muted, line, state-*). Their values are the design system's (ADR 0153,
   all screens to the Uptimo look); this decision changes layout, not colour.

## Consequences

- No data, route, server action or rule changes; the R6 behaviour (ADR 0149) is untouched.
- Tests that read the old layout (headings, the column widths u141 pins, the "Paper details" list) are updated on the seed branch.
- S22's approval is void until Nimish runs `loop approve S22-check-answers` again.
