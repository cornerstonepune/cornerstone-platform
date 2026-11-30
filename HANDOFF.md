# HANDOFF
_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-11-30 ~12:40 IST · **By:** coordinator · **Branch:** plan/g1-g4-chain-plan
**Active:** the Grades 1–4 curriculum chain. READ FIRST docs/loop/notes/curriculum-system-one-page.md, then ADRs 0126–0129 and docs/loop/specs/g1g4-chain-g1-maths.md.
## State
- DESIGN agreed by Nimish, 30 Nov ("Yes, start building"): one chain for every subject; every row carries its source, the prompt version that wrote it and the checker
  that passed it (one page). Topic = where, NCF competency = the skill or "none" with a reason (ADR 0126). One node per objective, taught in one or more grades; one grade and
  one subject at a time, each approved by Nimish (ADR 0127). The database is the master, a Google Sheet is its window and edit lane, marks follow their question (ADR 0128).
- PLANNED: slice 1, Grade 1 maths (ADR 0129). Tickets as files docs/loop/tickets/g1g4-1..7.md: 1 source loader, 2 subject sheet, 3 write station, 4 place station,
  5 check and the run, 6 marks follow their question, 7 the sheet. Seeds for 1 and 2 exist locally (9 and 16 tests fail for the planned reason); 3–5 need a second planning round.
- GATE 0 (the database guards, ADR 0125) is its own pull request, branch plan/g1-g4-gate0. Checked on a clean database: 16 own tests, core 237 passed 2 skipped, 54 of 54
  outside attacks refused or counted, each of its 10 triggers switched off in turn turns a test red. It changes the database, so it merges only on Nimish's go.
- A first copy of the sheet exists in the school's Drive (all 1,569 Grades 1–4 objectives as they are today, read-only in effect: edits do not flow back yet).
## Tests
- This pull request is documents only. tests/test_promises.py: 5 passed (30 Nov, before the split).
## Next step
1. Open g1g4-1..7 as issues; push seeds for 1 and 2 as plan/t<issue>; build 1 then 2; `loop plan` for seeds 3–5.
2. Before the first real Grade 1 maths run: a maths topic list (the database has 6, none for money, shape, time or measure), the NCERT list loaded by path, `--estimate`.
3. Ticket 7 needs the editor list (Nimish shares the sheet himself) and the `google-auth` dependency.
## Needs Nimish
- His go to merge gate 0. The cost of a run once `--estimate` gives the code's figure (planner's guess: about ₹2,300 a Grade 1 maths run; unchecked).
## Blocked / don't repeat
- No session sorts, rewrites or maps curriculum by hand or with a one-off script (ADR 0128). Answer keys come from published lists and the school's own lines (ADR 0129).
- Tests need DATABASE_URL and TEST_DATABASE_URL on every command; conftest falls back to the shared port 54329, which is never restarted.
- Next free ADR: 0130.
