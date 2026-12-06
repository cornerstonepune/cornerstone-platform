# HANDOFF
**Updated:** 2026-12-06 (night) · **By:** coordinator (Fable 5.2) · **Branch:** plan/science-resources (LOCAL ONLY, NOT pushed: repository is PUBLIC)
_School-OS planning lane. Other lanes (S22 Check page, Grades 1-4 chain): main's HANDOFF.md and `git show adfe1ab0b:HANDOFF.md`._

## State: planning only. NO development until Nimish agrees the plan.
- READ FIRST: docs/loop/notes/whole-plan.md (one page; sections 9 and 10 are the newest). Decisions: ADR 0140 (eight rules, three wings), ADR 0141 (fees, daycare, parent desk, screens, test rule).
- This branch lives in the worktree .loop/wt/plan-notes. Commits since 6 Dec: whole plan, ADR renumber 0138 -> 0140, goal-loop section, decisions.

## NEXT STEP (he said "Yes, change it", NOT STARTED)
- Change the loop plugin (repo nimishshah1989/loop, from a fresh worktree off origin/main, which is 0.8.5; ~/loop sits on builder-bash-rule, leave it):
  skills/loop-ticket/SKILL.md section 3: hidden tests only for money, privacy, access, database changes; add the screen-test rule of ADR 0141 item 8;
  agents/reviewer.md line 16 ("Name the missing test") must not ask for more screen tests; bump plugin.json to 0.8.6; PR, merge.
- /insights report read 6 Dec (~/.claude/usage-data/report-2026-12-06-190401.html; 50 rated sessions: 3 fully, 21 mostly, 20 partly, 6 not achieved). He asked to REVALIDATE: no band-aids, nothing that makes the harness bigger or slower. Revalidated list (reasoned, loop code NOT read yet: read it first, report sizes, then change):
  FIX AT THE CAUSE, in the tool, no new instruction: (1) `loop build` makes the build folder with dependencies installed; (2) builder shell starts in its folder so commits are not refused (= loop PR 10, needs his OK); (3) the builder's check covers only its ticket's files, repo-wide paperwork checks belong to the planner, and the retry limit drops from 3 to 2; (4) his approval command itself saves the approval file; (5) the handoff stop-hook reads the last commit, not the file's time.
  DROPPED as band-aids: a "Verified: NO" label (cause is (1)); "planner, deliverable first" reminders (cause is big inputs; the slice page fixes it).
  A SETTING, not a test: screenshots for his approval at his laptop width and a phone. No automated viewport audit.
  Test for any harness change: it removes a cause, it removes a step or a failure path, and it can be measured (docs/loop/metrics.jsonl has 2 rows: start recording time and tokens per ticket).
- Do NOT merge loop PR 10 (needs his OK); it fixes part of (b). Installed plugin on this Mac is still 0.8.4.

## Waiting on Nimish
- PROPOSED 6 Dec, his question "which part owns delivery": ONE delivery owner = the coordinator, judged only by the scoreboard (read from live, it cannot edit it). Duties: says done only from the scoreboard; keeps a coverage table (each agreed plan sentence -> slice -> check, nothing unassigned); owns the whole-journey checks between slices; one fixed report to him after each slice; stops and escalates instead of building something different. A separate fresh session audits the scoreboard against live. Today's coordinator is judged by merged tickets, which is why merged was reported as done. Waits for his yes; then goes into whole-plan.md section 9 and the loop's coordinator instructions.
- Yes or changes to: one goal per slice under /goal (section 9); slice order; database layout (no table moves, one owner wing per table).
- DECIDED 6 Dec late (ADR 0141 addendum): Grade 5 pays the Grade 4 fee. Bus/travel is its own charge with its own invoice per child who opts in (design open). A PARENT PORTAL is wanted beside WhatsApp (fees owed, paid, balance; my reading: view only, no online payment, since no gateway: confirm with him).
- Still open: the 10 daycare-only children; who records payments daily.
- Daycare: what "travel requested" means; how parents are billed today; carry past months or start clean.
- He should type /insights in a terminal claude (review of past sessions); change the daycare admin password (it was shared in chat).
- Seat payments due 15 Dec 2026 arrive before any system: office keeps a list. First instalment 20 March 2027.

## Not done
- Goal pages for family record, fee account, daycare; goal-plan.md section 3 and whole-product.html still show the old order.
- Loop 0.8.5 not proven on a ticket. WhatsApp message price not checked.

## Don't repeat
- Do not push this branch (public repository). Do not read names or numbers from the children sheet or the pii schema: headings and counts only.
- Do not type passwords into live sites; he signs in. Do not use a family's daycare access code.
- An empty design/brand.css does not mean a project uses the house kit: Argus has its own (docs/design/v2).
