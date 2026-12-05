# 0138 — The Check page is four labelled sections; a row's reason sits under its Result (amends the layout of ADR 0137)

Date: 2026-12-05
Goal: none yet — proved when built by browser tests of S22 R1–R5.
Status: accepted (Nimish approved S22 R1 to R5 on 5 Dec 2026; design/approved.json hash b7456157274f2f10).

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

## Build decisions (planner, 5 Dec 2026, unattended: recorded here instead of asked)

- Five tickets, chained where they share a file: **A** section 1 Paper details (`page.tsx`); **B** answers summary line, no Why
  column, reason under Result (`paper-checker.tsx`, `check-table.tsx`); **C** one-line photo tools (`paper-picture.tsx`,
  `paper-checker.tsx`; after B); **E** rows grouped by page when nothing waits (`check-table.tsx`; after B); **D** section 4, by skill
  then sign off (`page.tsx`, `paper-checker.tsx`, `lanes.tsx`; after A and C).
- Section 1 facts, in order: Child, Assessment (band · `weekWords(week)` · `KIND_WORDS[kind]`; "The skill" a link on it when the paper
  has a set), Sheet, QR, Scanned, Pages, This paper, **Signed off in this assessment** ("n of m papers back"; the drawing's two
  wordings of this label settle on this one). The walk line keeps `aria-label="This child's papers"`, `data-prev-paper` and
  `data-next-paper`, and reads "This child's other papers: N in all, ← previous (k of N), next (k of N) →, This child".
- The reason line under Result shows the tag the Why column showed; the whole sentence stays in the tag's title and a screen-reader
  span `[data-says]`. The `data-says-focus` line goes (it made the gap Nimish named). Settled rows show no reason (point 5: only rows
  that have one), so R1's reason on signed-off row 2 is not built: today's data holds no reason for a settled answer.
- The web Check specs are not `@core`, so PR CI does not run them: each ticket names the specs the coordinator runs before merge.
