# HANDOFF
**Updated:** 2026-12-05 (late night) · **By:** coordinator (Opus 5.5, session c31cb9a5) · **Branch:** plan/handoff-1205
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

## FIRST: S22 Check screen redraw is approved — build it before anything else
- Nimish approved S22-check-answers (ADR 0138, R1–R5). The approval sits UNCOMMITTED in the main checkout's design/approved.json; nobody discard it, the next `loop plan` commits it.
- NEXT: `loop plan "Ticket and seed the S22 Check screen redraw (R1-R5, ADR 0138)"`, build, review, merge, release, check live on the G3 Week 44 paper. This session missed this and worked the nightly tickets instead.

## Nightly green (M1) — where the tickets stand
- PR 1007 merged (ADR 0139). Full nightly not yet re-run on it.
- #1004 (timetable 'Music' from subject row, Sonnet, seed plan/t1004): 2 of 3 attempts USED, both on harness problems, not code. Build folder .loop/wt/1004 holds the builder's edits (7 files, uncommitted).
  - Attempt 1: local test DB `postgres` (port 54329) is stale — test_access_every_table + test_db_privileges fail on clean main too. `nightly_t` matches main (both pass). Use `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/nightly_t loop finish …`, or rebuild `postgres` (needs an empty db; `bin/testdb fresh` into a non-empty one fails at ring_a.sql "tenant already exists").
  - Attempt 2: `loop finish` dropped 5 of the ticket's files because `ticket_files()` in the loop CLI rejects paths with `(` `)` `[` `]` (e.g. `app/(app)/my-day/…`); plus the builder was denied Bash and wrote a Blocked section.
  - Before attempt 3: fix the loop CLI (proposed session "Loop tool: bracket paths and builder shell denials", PR in nimishshah1989/loop), OR have `loop plan` rewrite #1004's file list without bracket paths if impossible. Add the "Shell note" (one simple command per call; `uv run --directory packages/engine pytest …`; single-line `git commit -m`) to the brief. Not yet the rescue.
- #1005 (size:small, guide Check steps): attempt 1 BLOCKED on spec — test_guide also fails on the retired 'Say what the child wrote' in the page-level `buttons` list (~line 258 of apps/web/guide/pages/assessments.json), outside the allowed `check` section. NEXT: `loop plan "Fix #1005: allow the page-level buttons entry"`, then rebuild.
- #1006: `loop plan` job started this session (output: scratchpad c31cb9a5/plan1006.log). Check `gh pr list` for its PR before rerunning.
- After those: a plan job for the ~50 browser failures (list in run 47469315011).

## Don't repeat
- Don't run two `loop plan` jobs at once: they share the main checkout.
- Don't spend a builder attempt before confirming a failing test also fails on clean main.
