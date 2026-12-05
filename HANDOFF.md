# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 · **By:** planner (Opus 5.5, `loop plan`) · **Branch:** plan/s22-check-wireframe (from main 381471244; committed, NOT pushed)
**Note:** the coordinator's fuller handoff is on the local branch plan/science-resources (unpushed); main's earlier HANDOFF was from 26 Nov.

## S22 Check page redrawn (ADR 0138, proposed)
- design/wireframes/S22-check-answers.html: states C1–C7 replaced by R1–R5. Edit-before-print states 1–18 unchanged.
  R1 = a made-up G3 2026-W44 paper, Roll 14, sheet CS518B73, scanned 31 Oct 11:47 (live questions and mix: 23 answers, 12 right, 3 wrong, 8 blank), laptop.
  R2 = same paper before sign-off (16 wait, with the reader's reasons). R3/R4 = phone. R5 = every other action placed.
- Questions and mix from the live paper; roll, sheet code, scan time and every reading made up (repository is public). Educator shown as ‹Educator›.
- Rendered and looked at (Playwright, 1340 wide, laptop and phone frames). Tokens only; no raw hex, rgb or px.
- Approval: S22 is STALE now; the approval is Nimish's own, in his terminal.

## Blocked / waits for Nimish
- NOT PUSHED yet. Real roll, sheet code, scan time and readings were swapped for made-up ones (grep-checked); safe to push for his approval.
- Unverified: "1 of 5 back", "7 of 7 for this child" and "previous paper (6 of 7)" are copied from his screenshot words, not queried.
- After approval: one build ticket for the layout (no engine change).

## Grades 1–4 curriculum chain — plan (1 Dec)
- READ FIRST docs/loop/notes/curriculum-system-one-page.md, ADRs 0126–0129, docs/loop/specs/g1g4-chain-g1-maths.md. Nimish, 30 Nov: "Yes, start building". Tickets are files docs/loop/tickets/g1g4-1..7.md; seeds 1–2 exist, 3–5 need planning; #966 is the first slice. Before a Grade 1 run: topics for money, shape, time, measure; NCERT list by path; `--estimate`. Ticket 7 needs the editor list. No session sorts curriculum by hand.
- Gate 0 (ADR 0125) is PR 965: it changes the database, merges only on Nimish's go. Tests need DATABASE_URL and TEST_DATABASE_URL; never restart port 54329. Next free ADR: 0139.
