# 0138 — The Check page is four labelled sections; a row's reason sits under its Result (amends the layout of ADR 0137)

Date: 2026-12-05
Goal: none yet — proved when built by browser tests of S22 R1–R5.
Status: proposed (drawn at Nimish's request, 5 Dec; waits for his approval of the S22 drawing, states R1 to R5).

## Context

Nimish on the live Check page (a G3 2026-W44 paper), 5 Dec: no clear sections; the paper's details (sheet, QR, scanned,
pages) sit below the table but belong on top; the photo controls are three rows of big buttons; "The system read all 23
answers" and its caption leave a gap before the table; the Why column is empty on almost every row, so it reads as random.
Also: "Paper 1 of 5 back" and "Paper 7 of 7 for this child" contradict at a glance, and the green "1 of 5 papers back are
signed off" banner, the "nothing waits for you" chip and the "23 answers" line say the same status three times.

## Decision

1. Four sections, each with a heading and a rule: **1 Paper details** (top, one row of labelled facts: child, assessment,
   sheet, QR, scanned, pages, this paper's sign-off, the assessment's signed-off count; then previous / next paper back and the
   child's other papers on one line), **2 The page as photographed** (left, sticky on a laptop), **3 The answers** (right),
   **4 By skill, then sign off** (below, by-skill summary open).
2. Each status is said once: this paper's state and the assessment's progress are facts in section 1; the answer counts are
   one summary line in section 3, directly on the table ("23 read: 12 right, 3 wrong, 8 blank" + what waits for the educator).
   The green banner, the chip and the separate count line go. A banner remains only as the result of a press (signed off,
   marked away).
3. "Paper x of y back" (this assessment) and "paper x of y" (this child) are always labelled with which list they count.
4. Photo tools are one line: pages as one segmented control, then zoom − % +, Fit, Rotate, Open full size as small icon
   buttons. Phones keep pinch and drag, no zoom buttons; the photo is not sticky on a phone, each row's crop carries the check.
5. Table columns: Q, Question, Correct answer, Child wrote (crop), System read, Result, Action. No Why column: the one thing it
   held (error, "saving…", a person's note, or the reason tag) is a small second line under Result, only on rows that have one.
6. Every action of today's page stays (listed in S22 R5). ADR 0137's rules are unchanged.

## Consequences

S22's approval is void until Nimish approves R1–R5; the build ticket waits for it. The drawing keeps the live paper's
questions and mix of results (23 answers: 12 right, 3 wrong, 8 blank); the roll, sheet code, scan time and every reading
are made up, because the repository is public.

## Ticket C, measured (planner, 6 Dec 2026; unattended)

- At 1280 the photo's column is 256px (the answers 897px, which ticket B's 54.5rem table needs), so the wireframe's 32px tools (~285px+)
  do not fit on one line. Decision: laptop tools are `calc(var(--space-3) + var(--space-1))` (26px, above WCAG 2.2's 24px), gaps
  `--space-0`, no visible "Page" word (the group keeps its name "Pages of this paper"); phones keep `--tap`. A paper with many pages scrolls
  its tabs inside the line rather than wrapping. The grid stays 2fr:7fr. Ticket #1015, specs u142 (visible + holdout).
