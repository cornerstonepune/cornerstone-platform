# HANDOFF
**Updated:** 2026-12-06 (night) · **By:** coordinator (Fable 5.2) · **Branch:** plan/science-resources (LOCAL ONLY, NOT pushed: repository is PUBLIC)
_School-OS planning lane. Other lanes (S22 Check page, Grades 1-4 chain): main's HANDOFF.md and `git show adfe1ab0b:HANDOFF.md`._

## State: planning only. NO development until Nimish agrees the plan.
- READ FIRST: docs/loop/notes/whole-plan.md (one page; sections 9 and 10 are the newest). Decisions: ADR 0140 (eight rules, three wings), ADR 0141 (fees, daycare, parent desk, screens, test rule).
- This branch lives in the worktree .loop/wt/plan-notes. Commits since 6 Dec: whole plan, ADR renumber 0138 -> 0140, goal-loop section, decisions.

## NEXT STEP: change the harness. He said YES to all of it on 6 Dec (ADR 0141 items 8, 13, 14). No product code.
Work in a fresh worktree of nimishshah1989/loop off origin/main (0.8.5). Leave ~/loop alone (it sits on builder-bash-rule). READ THE CODE FIRST, then one PR, version 0.8.6, merge, install here, tell him plainly what changed and how big it was.
1. Screen-test rule (skills/loop-ticket/SKILL.md section 3, agents/reviewer.md line 16): a screen test checks only that the page opens for the right role, the main action works, the right words and numbers show, a refusal refuses. Never sizes, positions, gaps, colours, page structure. At most three checks a screen ticket. Hidden tests only for money, privacy, access, database changes.
2. Five repairs in the tool, no new instruction for builders: (a) `loop build` makes the build folder with dependencies installed; (b) builder shell starts in its folder = loop PR 10: he OK'd merging it, read it first; (c) the builder's check covers only its ticket's files, repo-wide paperwork checks go to the planner, retry limit 3 -> 2; (d) his approval command itself saves the approval file; (e) the handoff stop-hook reads the last commit, not the file's time.
3. Delivery owner: the coordinator's one goal is the next red scoreboard line green on live. Needs: a scoreboard command computed from live (no session edits it); the session-start hook shows it first; merge/release never marks a goal done; a coverage table (agreed plan sentence -> slice -> check) made by `loop init` with one check that fails on an unassigned sentence; a fixed report to him after each slice; a separate fresh session audits the scoreboard.
4. Screenshots for his approval at his laptop width (1280) and a phone: a setting, not a test. Record time and tokens per ticket automatically (docs/loop/metrics.jsonl has 2 rows).
Rule for every harness change: it removes a cause, removes a step or a failure path, and can be measured. Stop and ask him only if a change would add a step for builders or turns out much bigger than it sounds.
Dropped as band-aids: a "Verified: NO" label; "deliverable first" reminders. Evidence: /insights report 6 Dec (50 rated sessions: 3 fully, 21 mostly, 20 partly, 6 not achieved).
After the harness: goal pages for family record, fee account, daycare (whole-plan.md), each for his approval.

## Waiting on Nimish
- AGREED 6 Dec ("yes on all of that"): the delivery owner in the harness; the five repairs; merging loop PR 10. My reading, not his words: the parent portal shows fees and takes no payment (no gateway): confirm.
- Yes or changes to: one goal per slice under /goal (section 9; he understood it, no explicit yes); slice order; database layout (no table moves, one owner wing per table).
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
