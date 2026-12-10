# Handoff: Curriculum Studio, ticket 09 (#1398), second subject proof: English G2 from Cambridge 0058

Branch `studio/t09` (worktree /home/claude/wt/t09), pushed as `claude/project-thread-3sp5uu`, rebased on main 0cb91ef77.

## Update, 10 Dec (fixes for findings 1, 3b, 4 and the step-4 list size)
- Finding 1 fixed: `prompt_sheet.load` makes a subject's lowest seeded version live when no core pins that subject
  and it has no live sheet. Maths unchanged (pinned): `test_prompt_sheet_runtime` and the prompt-row snapshot pass.
- Finding 3b fixed: `lists.json` `banned_by_subject` (`default`/NUM: "borrow"; ENG: none); `rules.for_subject` picks
  them; `studio_objectives.skill(subject)` passes the build's subject.
- Finding 4 fixed: `studio._prompt` reads the subject's sheet (`prompt_sheet.for_run`).
- Step 4 size: `stmt.full_list_max` back to 150. A build with strands chosen lists only those strands' objectives
  (`studio_objectives.narrow`); over the cap, the refusal says to pick fewer strands. No bigger prompts.
- Still open: finding 2 (activate steps 3/4 prompts: the objective-writing checker failed clean 0.61 < 0.8 on live
  10 Dec, so fix its clean rate first, as lessons PRs 1378/1388 did); finding 3 cores (maths bytes); and
  `tests/test_prompt_sheet.py:225` (on main) assumes every seeded sheet is maths', so ENG sheets make it red. Changing it
  needs Nimish's OK (existing test).

## Result
English G2 from CAM-PRI-ENG-0058 reaches gate 1 through `POST /studio/builds` **with no code diff**. That needed rows, plus
four things the seeded rows do not do on their own (findings 1-2 below, set in the test's own transaction). So "rows
only" holds for the chain's code. It does not yet hold for going live: findings 1 and 2 are a load rule and a prompt
activation, not missing rows.

## Rows added (supabase/seed only)
- `supabase/seed/sheets/ENG/skill.learning-objective.v1.txt`: English's sheet for step 3 (writer, and its checker reads it).
  The same ten lines as maths' sheet, with English verbs, conditions and examples. No word rule for maths.
- `supabase/seed/sheets/ENG/statement_match.v1.txt`: English's sheet for step 4 (thing/action examples in reading,
  writing, speaking, listening).
- `supabase/seed/config.json` `stmt.full_list_max` 150 → 400. English G2 holds ~348 ENG objectives once step 3 has run
  (83 already there + 201 Stage 2-3 statements + split parts), so step 4 was refused ("band G2 has 348 objectives, over
  the 150"). Even one strand goes over 150. **Decision for Nimish**: each step-4 call now lists up to 400 objectives
  (about 3x the words a maths G2 call lists). The alternative is a code change: narrow the band list to the build's strands.
- Already in the seed, no change needed: subject ENG (`seed/english/subject.json`); framework + 609 statements
  (`docs/crosswalk/tables/`); `stmt.scope` CAM-PRI-ENG-0058 → ENG, Stages 1-4; `stmt.band_level` G2 → Stage 2, 3; units
  code `U-ENG-G2-NN` (t08); the campaign `cp-54` covers both purposes.

## The proof: `packages/engine/tests/test_studio_english_g2.py` (passes, ~19 s)
- The model is faked at its transport (`llm._dispatch`). `llm.generate` composes every prompt for real.
- Seed loaded as a deploy loads it (`settings.load`, `prompt_sheet.load`). A lead starts ENG G2 from 0058, whole
  framework. Asserts:
  - step 3 `done`, and every waiting G2 statement is now held by a new ENG objective (count = waiting statements);
  - step 4 `done`, with links only to Stage 2/3 statements of 0058;
  - step 5 `done`, units all `U-ENG-G2-*`;
  - g1, lessons and questions have no run (stopped at gate 1);
  - every call names ENG and asks with sheet v1. Each prompt holds ENG's sheet and not NUM's, and none of maths'
    sheet phrases.
- Set in the test, not by seed (each one is a finding below):
  - (a) prompts for steps 3/4 active;
  - (b) ENG sheets live;
  - (c) **Cambridge's words**: they are not in this public repo (text NULL + sha256). `engine frameworks cambridge-words
    --apply` fetches the PDF, and its host is blocked by this machine's proxy. So the test fills stand-in words (strand
    + a word from the fingerprint). On live they are real; unverified here.

## Findings: `packages/engine/tests/test_studio_english_gaps.py` (9 tests, all red; commit d627ba2e7, drop or keep)
1. **A new subject's seeded sheet never goes live.** `engine/core/prompt_sheet.py:126,152`: `load` activates a seeded sheet
   only if a core pins it (all pin NUM). ENG v1 loads as a draft, so runs for English silently ask with maths' words. The
   Studio's "Make live" needs a build first and a score. Smallest fix: in `load`, also make the lowest seeded version
   active when the subject has no active sheet and no core pins that subject. Or decide that a new subject's v1 goes live
   only by score, and say so in the Start page.
2. **Steps 3 and 4 have no active prompt on the seeded rows: every subject, maths too.**
   `supabase/seed/skills/learning-objective/SKILL.md:8` `active: false`; `supabase/seed/prompts.json:3874,3925`
   (statement_match v1, v2 both `active: false`). `studio_work.py:47,76` ask with no version, so with a real model steps
   3/4 raise "no an active prompt" before any call. The existing Studio tests fake `llm.generate` and miss it. Smallest
   fix: a seed change, `active: true` on learning-objective v5 and statement_match v2, after their evals are scored
   (rule 7). Not done here (that needs Nimish's call).
3. **Maths' word rule in the cores.** `supabase/seed/skills/_frame/write.txt:18` and
   `supabase/seed/prompts/statement_match.v2.txt:22` ("exchange" or "regroup", never "borrow") reach every English prompt.
   `supabase/seed/skills/learning-objective/lists.json:78` bans "borrow" for every subject: code
   (`engine/skills/rules_skills.py:70`) refuses "The child asks the librarian ... to borrow a picture book."
   - Smallest fix: move the clause to the NUM sheets (new versions, scored) and keep only "educator, never teacher" in
     the cores.
   - For lists.json: make `banned` per subject, a code change, or drop "borrow" from the shared list and leave it to
     the NUM sheet.
   - Not blocking: CLAUDE.md lists it as a school-wide word.
4. **The Studio shows and prices an English step with maths' words.** `engine/curriculum/studio.py:208-217` `_prompt`
   reads the `prompt` row, never `prompt_sheet.for_run`. The run view's Prompt tab shows the NUM sheet for an ENG build,
   and step 4's price (`studio_run.py:229`, `studio_sheet.py:191` via `prompt_of`) is priced on maths' words. Smallest
   fix: in `_prompt`, return `prompt_sheet.for_run(conn, row, purpose, subject)` (select `id, tenant_id, subject` too).
5. Noted, not tested:
   - a sheet is scored on the skill's own gold cases (mixed subjects: 13 numeracy, 9 literacy, 6 phonics of 60), and step
     4 on every subject's earlier machine links. There are no English-only cases;
   - after gate 1, `seed/skills/lesson/SKILL.md:15` `sources` names "Cambridge Primary Mathematics 0096" (t05's note);
   - the SPEC calls this "goal C5", but scoreboard/ADR 0195's C5 is cost per chapter. This proof is ADR 0195's G8
     ("definition of done").

## Scoreboard line (draft, for a plan/ branch; scoreboard.json is protected)
```json
{
  "says": "A second subject, English Grade 2 from Cambridge 0058, runs through the Studio to gate 1 with rows added and no code change.",
  "slice": "curriculum-maths",
  "check": "bin/engine curriculum goal g8-second-subject --live",
  "expect": "PASS g8-second-subject",
  "built": "cd packages/engine && uv run pytest -q -p no:cacheprovider tests/test_studio_english_g2.py"
}
```
- The `check` needs a new name in `engine/curriculum/goal.py` `NAMES`/`CHECKS` (goal code, plan branch).
- It should PASS when an ENG G2 `curriculum_build` from CAM-PRI-ENG-0058 has `objectives`, `link` and `units` runs
  `ok`, and every 0058 Stage 2-3 statement is held by an ENG G2 objective.
- Every step-3/4 `flow_run` of the build should carry `request.sheet.subject = 'ENG'`.
- g1 has no run, or a signer's.
- Named g8 (ADR 0195's G8), not c5 (taken by cost per chapter).

## An existing test the ENG sheets turn red (plan-only: not edited here)
- `packages/engine/tests/test_prompt_sheet.py:225`,
  `test_a_school_without_the_subject_loads_its_prompts_as_before_and_skips_the_sheets`, asserts
  `all(MATHS in s for s in skipped)`. That assumes every seeded sheet is maths'. With the ENG sheets, the school with no
  subjects also skips `sheet ENG/...`, so it fails.
- The behaviour is right: every sheet is skipped, and each skip names its reason.
- Fix on a plan/ branch: `all("no subject" in s for s in skipped)`, or filter to MATHS before the `all`.
- Until then, commit 1d7c964db has one red nightly test. `tests/core.txt` does not list it, so per-PR CI does not run it.

## Runs
- `bin/check`: 75 passed, 4 skipped.
- `-k "studio or sheet or prompt or stmt"` (findings file deselected): 366 passed, 2 failed.
  - Failed: `test_studio_step_runs` step 6 (known flaky, failing on main too) and `test_prompt_sheet.py:225` (above).
  - `test_studio_english_g2.py`: passes.
  - `test_studio_english_gaps.py`: 9 failed by design.
- Database: `bin/testdb fresh` on `t09` (port 54329). The Cambridge PDF download was blocked; the words were stood in
  inside the test only.
