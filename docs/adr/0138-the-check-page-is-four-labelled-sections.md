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

## Ticket design (planner, 5 Dec 2026, second session; unattended)

- Order is a chain, since the tickets share files: **A**, then **B** (B moves "Paper x of y back" checks to section 1, so it needs A),
  then **C** and **E** (both after B), then **D** (after A and C). New specs: `apps/web/tests/u140-check-paper-details.spec.ts` (A),
  `u141-check-answers-line` (B), `u142-check-photo-tools` (C), `u143-check-rows-by-page` (E), `u144-check-by-skill-sign-off` (D); hidden
  twins under `apps/web/tests/holdout/` (same names; the "steps" project's regex `[sumpe]\d+-` matches them; not @core, so the coordinator
  runs them before merge). Fixtures: `tests/check-page.ts` (`aCopy`, `open`, `seen`, `unsure`…); a page-2 answer is `more: {i: {page: 2,
  file_page: 2}}` (paperAnswers reads `file_page` from raw_read). Check-page papers have a capture, so `scanFacts` is never null there.
- **A** (`page.tsx`): `<section aria-label="Paper details" data-section="details">`, h2 "1 · Paper details", first in `checking`. Its `dl`'s
  `dt`s, in order: Child, Assessment, Sheet, QR, Scanned, Pages (QR/Scanned/Pages only with a scan), This paper ("Signed off" / "Not signed
  off"), Signed off in this assessment ("n of m papers back", n = signed-off papers in `back`, m = `back.length`), then "← Previous"
  (`data-prev-back`, back[place−1]) · "Paper p of m back" · "Next paper back →" (`data-next-back`, back[place+1]). Assessment dd = band ·
  `weekWords(week)` · `KIND_WORDS[kind]` (lib/queries-papers.ts), "The skill" link when `set`. Walk line `aria-label="This child's papers"`
  always when child_id; "This child's other papers: N in all, ← previous (k of N), next (k of N) →" only when siblings > 1, then "This
  child". `side` keeps only the leads nav, minus This child and The skill. Old specs: u76-no-paper-and-spares:116 region "This scan" →
  "Paper details"; u78-whose-paper:285/291/295 → "This child's other papers: 2 in all"; s4:281-286 link names → /← previous \(\d+ of \d+\)/,
  /next \(\d+ of \d+\) →/.
- **B** (`paper-checker.tsx`, `check-table.tsx`): drop `[data-part=standing]`, `[data-take]`, `[data-how]`, `[data-says-focus]`; add h2
  "3 · The answers" and `[data-summary]` straight on the table: "{N} read: {tally(items, rows)} · {left} wait(s) for the educator: Reading
  correct or Blank on each|it" or "… · nothing waits for the educator". Why column goes; under Result a second line `[data-reason]`
  (`id="said-{id}"`): error > saving… > note > waits tag `[data-why]` (title = says), plus b-vh `[data-says]` sentence on waiting rows.
  Widths: Q 3, Question 10, Correct answer 6, Child wrote 5, System read 5.5, Result 10.25, Action 14.75 (= 54.5rem, fits 1280). Old specs:
  u135:56-58,164,221-222; u136:84 (→ `[data-section=details]`),124; u137:112-113 (no Why); u3-marking:159; p6:124-131 and s4:39 (regex →
  /(\d+) waits? for the educator/); u78:243; s4:29,193,240,307 and u79:60,103-109 (says-focus → `tr[data-q] [data-says]`).
- **C** (`paper-picture.tsx`, `paper-checker.tsx`): h2 "2 · The page as photographed" on every width; one bar `[data-part=photo-tools]`:
  page buttons (group "Pages of this paper", names "Page 1"…) passed into `Zoom` as a leading slot, then − % + Fit (hidden below lg), ↻
  (aria "Turn the page a quarter") and ⤢ (link name "Open full size", keep `data-page-open`; u50:122 keeps passing). Proof: one row at 1280
  (all controls' tops within 4px), ↻ and ⤢ visible and zoom buttons hidden at 390.
- **E** (`check-table.tsx`): with nothing waiting, one open fold per page, head "Page {p} · questions {first}–{last}" ("question {x}" for
  one); with rows waiting, unchanged (waits fold + "read and marked by the system" fold). Old specs: u135:219-224 (Indu now 6 rows shown),
  u135:276 and u136:178 (no "Show them" click for Hari).
- **D** (`page.tsx`, `paper-checker.tsx`, `lanes.tsx`): PaperChecker renders `<section aria-label="By skill, then sign off">` (h2 "4 · By
  skill, then sign off") after the photo/answers grid, from new slots `bySkill`, `finished`, `leads` (replacing `side`) and `more` (the
  More-about fold, rendered in section 3 under the table). Lanes' details open by default. The "papers back are signed off" Notice shows
  only when the last paper back is signed off and some are not back (R5); the Signed-off press notice moves into section 4; a paper loaded
  signed off shows the quiet line "A signed-off answer is changed with ⋯ › Correct this answer on its row: a new line of evidence, the old
  kept." Keep `data-part=leads` and its link words (u96:89 passes). Hidden: Hari's (not last) signed-off paper shows no such banner.
- **Amendment (6 Dec 2026):** C+D+E are now one ticket (#1017) because each extra ticket costs a full CI and review round.

## Ticket C, measured (planner, 6 Dec 2026; unattended)

- At 1280 the photo's column is 256px (the answers 897px, which ticket B's 54.5rem table needs), so the wireframe's 32px tools (~285px+)
  do not fit on one line. Decision: laptop tools are `calc(var(--space-3) + var(--space-1))` (26px, above WCAG 2.2's 24px), gaps
  `--space-0`, no visible "Page" word (the group keeps its name "Pages of this paper"); phones keep `--tap`. A paper with many pages scrolls
  its tabs inside the line rather than wrapping. The grid stays 2fr:7fr. Now part of #1017; specs u142 (visible + holdout).

## Ticket B, measured (planner, 6 Dec 2026; unattended)

- **A row that waits is two lines; a settled row is one.** R1 and R2 draw the reason as `.why { display: block }` under the Result chip,
  and decision 5 says the second line shows "only on rows that have one". So rows are not all one height: at 1280, waiting rows measure
  49px (chip + one reason line), settled rows 44px. The reason is not moved inline beside the chip (the Result column, 10.25rem, cannot
  hold "✕ Wrong" and "Read as wrong" side by side without wrapping). u137's rule changes from "every row one height" to: rows of one kind
  (waiting / settled) are one height within 1px, every row ≤ 60px, and every reason line is one height (nothing wraps).
- **The waiting count is a tag in the waiting tone**, as R2's `chip wait`: in `[data-summary]`, the part "{n} wait(s) for the educator: …"
  is a `Tag of="wait"` inside `<span data-waits>`. R2's "◷" glyph is not drawn (the line's text is matched whole by several specs; the
  tone carries the state). "nothing waits for the educator" stays plain text. R1's per-mark chips on the tally are not built (not raised).
- **The line names what each waiting row needs.** A waiting row whose tag says "Type a number" (something code cannot mark was typed)
  cannot take Reading correct, so the line no longer tells the educator to press it: of the `left` rows, k need a number. k = 0 →
  "Reading correct or Blank on it|each"; k = left → "type the number or press Blank on it|each"; otherwise "Reading correct or Blank on
  {left − k}, type the number or press Blank on {k}". The predicate is the table's own (`unmarked`), exported, never written twice.
- Specs: u137:66 (rule above), u141 visible (tone tag; "type the number"), u141 hidden (mixed counts; a guessed row keeps `[data-sentence]`
  and never gets `[data-says]`, after a press too; the old :60 case read a row the first serial test had already said blank). In #1017.
