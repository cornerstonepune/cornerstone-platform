# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 · **By:** main session (learning map) · **Model:** claude-opus-5-5
**Lanes:** M6 K1 pilot (G6.8 live) · learning map G1–G4 (ADR 0119) · **Branch:** plan/learning-map

## K1 pilot — state (verified 13:06 IST)
- Live: K1-A 21 children, educator account, 99 slots (23 Nov-4 Dec). **17 of 45 teaching slots have a rubric** (rest: 14 Sports Day practice, 10 past 23-25 Nov, 4 with no activity attached). Voice key set. #952 and #957 released; Smelling Bottles rubric seen on the live site.
- Unproven: 0 K1 marks, 0 evidence; no mark on live has produced evidence_event; child summaries last computed 18 Nov; no website voice note tried; educator sign-in unchecked.
- Next: (1) save one real mark; trace it to evidence_event and the child page. (2) Tick PROJECT.md G6.5-G6.8 as live proves; merge #949; `loop clean 955`; remove worktree scratchpad/g68.
- Nimish to OK model-drafted level words of F001-F006. Tickets: educator picks activity on S3; later fortnights' load; voice confirm default; 30 s cap; silent voice failure; add test_k1_offer_only.py to tests/core.txt; `tt_edit.py:120` checks the old subject; #948 notes.

## Learning map G1–G4 — state (30 Nov; ADR 0119)
- Nimish agreed the direction: three maps, 72 skills, maths first. Waiting on him: the teaching chain and the one table, on the page claude.ai/artifact/SUHZ22oWk7NUjdgPvzcRG7.
- Nothing built or changed on live. #958's mapping is still in the database; no screen reads it, and none should.
- Research notes, the audit of 244 skills, the 72-skill map and the page source: ~/cornerstone/learning-map-research (private; this repository is public).
- SYSTEM FIRST (Nimish, 30 Nov, ADR 0119 addendum): no clean-up by hand, no session-made rows. Spec written: docs/loop/notes/curriculum-workflow-spec.md, APPROVED by Nimish 30 Nov (goal and bars as written; CHANGED same day to MAKER-CHECKER: no row-by-row signing; rows auto-publish after a measured checker; Nimish marks each station's answer key once and reads a 30-row sample for the first two topics; educators' edits in use feed back (ADR 0119, second addendum; spec stations 11-13)). Next session: PROJECT.md milestone + step-1 tickets only (data model first), no curriculum rows by hand. 11 skills exist in supabase/seed/skills, 1 active, none scored. First topic: maths add/subtract. One private item waits for his explicit yes: the first callout in the page's Cambridge section.
- Close #954 and #956 (superseded). Nimish wants this run directly, without loop tickets; G1–G4 only.

## Don't repeat / blocked
- One owner per PR. Long sessions stall on the context budget. `loop build` splits --allowedTools; a builder under a scratchpad worktree gets no shell: let `loop finish` run the checks.
- An ADR Goal line naming a PROJECT.md goal must read `Goal: none — proved by …`.
- Main checkout may be on another session's branch: use a worktree, never switch it. Separate test DB per job.
- `nightly` on main failed 25 and 26 Nov. Never print child names; passwords/keys typed by Nimish only.
