# HANDOFF
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 ~13:15 IST · **By:** coordinator (Opus 5.5) · **Branch:** plan/science-resources (local; repository is PUBLIC, not pushed since 15d7c0d65)
**Active:** Grades 1–4 consolidation. READ FIRST docs/loop/notes/curriculum-system-one-page.md (PROPOSED, waits for Nimish's yes → ADR 0128; he found the work chaotic: no hand sorting, no new model changes). Then the brief, section FINAL STRUCTURE.
## State
- MODEL accepted (ADR 0126): topic = where (one home), NCF competency = the skill or "none" with reason, 8 capabilities = how. Marking sheet dropped (ADR 0124).
- GATE 0 (guards, ADR 0125): branch plan/g1-g4-gate0 in an isolated clone, scratchpad/gate0 of session 472000b7. Pass 1: own tests 7 passed, core 233 passed 2 skipped;
  but 8 of 10 probes (scratchpad/probe.py) got a bad row in. Pass 2 running. Then rework to ADR 0126, re-run probes, PR.
- ORIGIN of the objectives: school syllabus tabs in the grade Planning Sheets (30 of 33 sampled lines found). Sentences are Claude's (16 Nov, rule 7 bent).
  In the import G4 repeats G3 (301 of 400; maths 88 of 89). Scoreboard H13 = 383. The school's own G4 tab is a find-and-replaced copy of G3; the Parent planner tabs differ from it.
- EXAM KEY, G1–2 maths: 67 NCERT outcomes in ~/cornerstone/learning-map-research/ncert (private README). Match competencies by title, not code. G3–5: none found.
- PLACING: `skill-link` allows two homes, cannot say none, its key measures another task; build a new station. Checkers are weak (objective writer catch 0.306, 17 Nov).
- ADR 0122 correction: borrowed files gave two small rules for the first three stations.
- Science prototypes: separate repo (ADR 0123). My Day navigation note (docs/loop/notes/my-day-navigation-2026-11-30.md): unanswered.
## Tests
- tests/test_promises.py: 5 passed (last run after ADR 0126). Scoreboard H13 run on live; the rest of that file not re-run since it changed.
## Next step
1. Gate 0 pass 3 checked: tests hold, 5 of 37 probes got in (scratchpad/probe3.py: wording/topic not the checked one, two competencies, competency + none, kind not academic). Pass 4 running (job5.txt, clone gate0). Chain spec + tickets T1-T7 running (job4.txt, clone chain). Then verify.sh + probe3.py + triggers off; push one squashed commit without the brief.
2. UNIT BY UNIT (ADR 0127), Nimish approves each: Grade 1 maths first: gathered, sorted in ~/cornerstone/learning-map-research/units/g1-maths/sort.md (96 school lines; 16 live events out; N001-N010 are second halves). Next: place (needs the new station). Then G2, then G3+G4.
3. New placing station, scored on the server (model key only there), within ₹5,000 to the end of the maths pilot.
## Needs Nimish
- GIVEN 30 Nov: "Yes, start building" (the one page + ADR 0128, Grade 1 maths first). Coordinator decides technical either/ors. Nothing goes to live without his go.
- ANSWERED: Grade 4 has one child, taught with Grade 3, so the copy is a shared class (ADR 0127). Open: what side/cross edges mean; #956: close? Navigation shape.
- Given: gate 0 PR push ("yes push it", that clean branch, no merge); go for gate 0's database change once verified; budget; NCERT/NCF wording may be used.
## Blocked / don't repeat
- Unpushed commit 97d5e237e carries a licensing detail: ask before pushing this branch. Never push gate 0 until every probe is refused.
- Query live before calling a count unknown. Port 54329 is shared: never restart it. Planning subsessions push by default: use the no-remote clone. Don't touch
  plan/k1-pilot-offers. Next free ADR: 0129. ADR 0121 kept for the old #956 short route. The hook blocks Bash text quoting the approval command.
