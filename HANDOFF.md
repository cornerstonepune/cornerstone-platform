# HANDOFF
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-01 · **By:** coordinator (Opus 5.5) · **Branch:** plan/science-resources (local; repository is PUBLIC, NOT pushed since 15d7c0d65: see Blocked)
**Active:** Grades 1–4 consolidation. READ FIRST docs/loop/notes/curriculum-system-one-page.md (PROPOSED, waits for Nimish's yes → ADR 0128; he found the work chaotic: no hand sorting, no new model changes). Then the brief, section FINAL STRUCTURE.
## State
- MODEL accepted (ADR 0126): topic = where (one home), NCF competency = the skill or "none" with reason, 8 capabilities = how. Marking sheet dropped (ADR 0124).
- GATE 0 (guards, ADR 0125): branch plan/g1-g4-gate0 in an isolated clone, scratchpad/gate0 of session 472000b7. Pass 1: own tests 7 passed, core 233 passed 2 skipped;
  but 8 of 10 probes (scratchpad/probe.py) got a bad row in. Pass 2 running. Then rework to ADR 0126, re-run probes, PR.
- ORIGIN of the objectives: school syllabus tabs in the grade Planning Sheets (30 of 33 sampled lines found). Sentences are Claude's (16 Nov, rule 7 bent).
  In the import G4 repeats G3 (301 of 400; maths 88 of 89). Scoreboard H13 = 383. The school's own G4 tab is a find-and-replaced copy of G3; the Parent planner tabs differ from it.
- EXAM KEY, G1–2 maths: 67 NCERT outcomes in ~/cornerstone/learning-map-research/ncert (private README). Match competencies by title, not code. G3–5: none found.
- PLACING: `skill-link` allows two homes, cannot say none, its key measures another task; build a new station. Checkers are weak (objective writer catch 0.306, 17 Nov).
## Tests
- tests/test_promises.py: 5 passed (last run after ADR 0126). Scoreboard H13 run on live; the rest of that file not re-run since it changed.
## Next step
- FIRST (1 Dec), LIVE SLOWNESS: Nimish said "Yes, fix 1 and 2" of docs/loop/notes/assessment-feedback-2026-12-01.md. `loop plan` was started ONCE in a clean worktree of main: /private/tmp/claude-501/-Users-nimishshah--claude-spares-spare-L1BKaM/6fcdce93-5460-4a99-ab01-a915ceb9410f/scratchpad/speed (job.txt, plan.out beside it). Read plan.out, `gh issue list`, `gh pr list` BEFORE starting it again. Expected: A) size:small ticket + seed, edit_paper.py bank() as exists; B) PR plan/item-counts-index (migration + ADR 0130 or later). It may not merge.
  Then: `loop prep/build/finish` A from that worktree, reviewer on both PRs, report. B's merge changes LIVE: only on Nimish's go. Ask with it: VACUUM of item on live (5,029 of 17,569 pages not all-visible).
  UNPARKED by Nimish 1 Dec ("Yes, unpark it"): fix the u90 /timetable red FIRST, own ticket and PR from main: fix the page (K2 band cards, 58px gap), never the test; it must not change the approved S6 wireframe, else ask. This go covers that fix only, not #964, #965 or the index migration.
  GIVEN 1 Dec ("Yes, deploy it"): item A may merge and its usual engine deploy run (reload settings, re-enter papers, re-mark typed answers) after CI green + reviewer PASS; compare typed-answer marks before and after and report. Not item B, not a second deploy. Session local_58b4088c runs it.
  Asked, unanswered: "same paper" rule (item 4); date, class and roll for item 5; Supabase plan (free) and backups (docs/backup.md says not confirmed). Items 3, 4, 6 not started. Cause "short of memory/CPU" is inferred, not measured.
1. PRs OPEN, clean branches from main (worktrees scratchpad/prA, prB): #964 plan (design, ADR 0129, spec, tickets g1g4-1..7 as files) — merge when green and reviewed; #965 gate 0 — verified (16 tests, core 237, 54/54 probes scratchpad/probe4.py, 10/10 triggers), a merge applies it to LIVE (migrate.yml), so only on Nimish's go.
   After #964: issues from the ticket files, seeds plan/g1g4-1, -2 (clone scratchpad/chain) rebased on main as plan/t<issue>, build 1 then 2, loop plan for 3-5.
2. UNIT BY UNIT (ADR 0127), Nimish approves each: Grade 1 maths first: gathered, sorted in ~/cornerstone/learning-map-research/units/g1-maths/sort.md (96 school lines; 16 live events out; N001-N010 are second halves). Next: place (needs the new station). Then G2, then G3+G4.
3. First real Grade 1 run is blocked by: no maths topic list (6 topics, none for money, shape, time, measure); NCERT list is a private file to load by hand. Estimate ~Rs 2,300 a Grade 1 run (unchecked) against Rs 5,000 for all maths: tell Nimish once --estimate gives the code's figure.
## Needs Nimish
- GIVEN 30 Nov: "Yes, start building" (the one page + ADR 0128, Grade 1 maths first). Coordinator decides technical either/ors. Nothing goes to live without his go. SHEET made at his request (all 1,569 objectives as live; link in memory, not in the repo); he shares it himself; edits do not flow until ticket 7.
- Given: gate 0 PR push ("yes push it", that clean branch, no merge); go for gate 0's database change once verified; budget; NCERT/NCF wording may be used.
## Blocked / don't repeat
- MAIN IS RED since 30 Nov 01:23 UTC with no code change since green on 26 Nov: apps/web/tests/u90-design-system.spec.ts:113 (/timetable, 58px card gaps) fails on main, #964 and #965. Cause known (K2 band cards); parked until 1 Dec, now UNPARKED (see Next step).
- Unpushed commit 97d5e237e carries a licensing detail: ask before pushing this branch. Never push gate 0 until every probe is refused.
- Query live before calling a count unknown. Port 54329 is shared: never restart it. Planning subsessions push by default: use the no-remote clone. Don't touch
  plan/k1-pilot-offers. Next free ADR: 0129. ADR 0121 kept for the old #956 short route. The hook blocks Bash text quoting the approval command.
- GOAL G1 add/sub, turn 8 of 8 (last): run 3 on ba59e7108 (objective-write v2, place v3, maths rules facts/efficient/simple; exam leaks removed) 7/7, 9 objectives, Rs 63 (total Rs 196). Sheet tab = run 3; result units/g1-maths/addsub_result_v3.json. UNSCORED. APPROVED by Nimish 30 Nov, all 9 as written (approval covers the wording only: no merge, no live load). Do not rewrite 8 and 9. NEXT (waits for his go): same goal for 'Numbers & Place Value', 6 lines, topic NUMSENSE exists; first the rule 'makes sense without its heading' + planted bad examples for the checker. Weak: word-problem and number-line objectives lost the operation; both NCERT modelling outcomes matched to word problems (thin). Checker is too soft. Branch t966 unmerged; hidden loader test still fails (15 other chain tests pass). Guards PARKED (the timetable test is not, since 1 Dec).
