# Audit lane 2 — the engine, its workflows, the n8n flows (4 Dec 2026)

Read-only. Evidence: workflows.json, packages/engine (AST import scan, run from scratch), n8n/workflows/*.json, HANDOFF.md, PROJECT.md §2/§5, `gh run view 47200078329` (nightly of 3 Dec), read-only SELECTs on live `flow_run`. Gap classes: missing / half-built / built-not-used / duplicated / unlinked / inconsistent.

## 0. Worst first
1. **The four n8n flows that "run" the platform have never run.** Live `flow_run` has zero rows for `graph_nightly`, `voice_cleanup`, or timetable-suggest (F4/F5/F6). README says "Not live until imported" (n8n/README.md). `deploy/compose.server.yml` has 0 mentions of n8n (grep -c = 0); only the pilot `deploy/compose.yml` has it. PROJECT.md §6 line 198: "Is n8n hosted, and where?" still open. F1/F2 have no live rows either (last `item_generate` 18 Sep). Class: built-not-used. Result: voice recordings are never auto-deleted (a privacy promise, ADR CP-10), the skill graph is never nightly rebuilt (PROJECT.md M2 G2.1 open).
2. **No workflow is declared with start / owner / approver / hand-on.** workflows.json has `takes`, `gives`, `who`, `built` per step. It has no trigger field, no single owner, no approver field. The blueprint (school-os-blueprint.md §3) says it has "the same six lines". It does not. Class: inconsistent.
3. **Money, stock, attendance, staff, people live in `core/`, outside the map.** core/money_claims.py (326), money_rules, money_queue, money_import, stock.py (345), stock_arrived, attendance.py, people.py (393), staff*.py. workflows.json mentions none as a step (`grep -c` money|stock|attendance = 1, and that is only w2_print/stock_buy.py under N4). `core` is described as "database connection, seed loader, class list, settings, history log". It is 6,448 lines / 47 files with whole business domains. 7 of 11 money files and 3 of 5 stock files sit there. Class: unlinked + inconsistent.
4. **N4 is a dumping ground.** One step "The week's declaration" owns 62 files, 9,946 lines: timetable (39 files), materials (17), fortnight, plan authoring, K2 timetable, educator gate. Not one block. It is also marked "partly" built. Class: inconsistent.
5. **W1 and W2 depend on each other (cycle); W3 and W4 reach into both.** 23 file-level hand-overs, all declared (test_layout.py passes the rule). But: w1_bank/question.py -> w2_print/library.py AND w2_print/library.py -> w1_bank/inventory.py. W3 -> W1 and W2. W4 -> W2 and W3. The "who may mark / educator gate" rule lives in w2_print/educator_gate.py and is imported by W1 and W3 (22 importers). A person-lookup (`--by`) lives in w1_bank/cli_map.py and is used by three W2 CLIs. Shared things sit inside a workflow. Class: duplicated-ownership / inconsistent with "self-contained block".
6. **Nightly CI has failed 8+ nights running** (gh run list: 26 Nov to 3 Dec all failure). 3 Dec: browser shards 1-5 failed, `proofs` failed ("6 new tables have a named owner"), engine shard 2: `1 failed, 244 passed` (test_python_pin: loop.yml lacks UV_PYTHON). So engine code is mostly green; the noise is browser + CI files. PROJECT.md §5 "Gaps" still says "not diagnosed".
7. **Outside calls outside adapters/.** PROJECT.md §2 says "outside calls only in adapters/". Found: w3_read/inbox.py:57 (`urllib.request.urlopen` Drive file), core/cambridge.py:39-40 (fetch PDFs), w1_bank/english_words.py:97 (downloads a dictionary), checks/live*.py (live site, subprocess). No test enforces this (test_layout.py checks imports of engine files only). Class: inconsistent.
8. **"Send" is a flag.** POST /reports/send "Mark a report sent. Nothing is delivered" (api/routes/reports.py:69); the website calls it (children/reports/actions.ts:44). W4's hand to the parent ends at a database flag. No WhatsApp, no email. Class: half-built (workflows.json N12 admits "not built: sending it to a parent").

## 1. Every workflow today

Folder lines (engine code): w1_bank 13,120 · w2_print 12,169 · w3_read 10,266 · w4_close 1,640 · assess 10,482 · core 6,448 · checks 3,878 · api 5,969 · adapters 2,208 · skills 1,344 · cli 403. Total 67,927 code vs 79,131 test lines (1.16 : 1).

Start column: P = a person on the website or CLI. "Live?" is from live `flow_run` and HANDOFF/PROJECT.md. Model = prompt purpose (all are seeded rows, see §5).

| Step | Name | Starts | Reads | Work by | Writes | Hands on (how) | Approver | Proven on live? |
|---|---|---|---|---|---|---|---|---|
| N1 W1 | Skill sets and ladder (9,582 lines, 54 files) | P: `engine curriculum …`, /curriculum/*, /setup pages. F1 webhook `bank/refill` has no caller | skill registry, taxonomy, curriculum seeds | code drafts; models: curriculum_map_propose/validate, k2_page_draft/validate/check, k2_materials_split, lo_skill_match, statement_match, skill.* (12 stations) | skill_set, rung, taxonomy_case, misconception, curriculum rows | DB rows only (`skill_set`, `rung`) to N2 | a person ratifies (`engine ratify`, `approval` kind skill_level 178 rows) | Yes for approvals (to 15 Oct). Curriculum model runs Nov 4-17 (thousands of flow_run). Tests: test_graph_rule core. |
| N2 W1 | Question bank (3,537) | P (`engine bank fill`) or F1 06:00 (never ran) | skill_set, case | code (`assess`); models item_generate, language_review, pedagogy_review, english_generate | `item` | DB row `item` to N5/N6 via `w1_bank/inventory.py` (direct function call from W2) | `approval` kind item: 7,728 rows, last 15 Oct | Yes (items exist, 13 item_generate ok 17 Sep). Tests test_bank_fills (nightly). |
| N3 W3 | Old papers read in (1,216) | P: `engine legacy import` | scans on a Mac | code + legacy_extract model | capture, item_result | DB | person checks | Used Sep (74 legacy_extract ok). No test names the purpose. No eval. |
| N4 W2 | Week's declaration (9,946, 62 files) | P (timetable pages, fortnight approve); F2 webhook `week/build` has no caller; F6 nightly never ran | educator note, timetable rules, skill sets | code (FET + OR-Tools CP-SAT solvers); model: week_skills, plan_line_kind, plan_line_match, materials_read | fortnight.state, timetable_rule, session, timetable_run, approval kinds timetable/_live/_clash, change_log | DB (session rows) to N5 | educator confirms; coordinator approves fortnight | Partly. PROJECT.md: tt_fill test; browser u112/u113 red. |
| N5 W2 | Child's next paper (833) | P (`engine week prescribe`, website /make) or F2 | child_skill_state, evidence_event | code | prescription, sheet_instance | DB | none | Yes: `papers_make` 45 runs, last 3 Dec. |
| N6 W2 | Worksheets and packs (912) | P / F2 | prescription, item | code (render in assess) | sheet_template, sheet_instance, PDF | DB | none | Used (530 sheet_instance). PROJECT.md: "unverified, s3-worksheets red". |
| N7 W2 | Educator approves pack (477) | P on website | sheet_instance | person | papers marked printed | DB `approval` kind sheet 677 rows, last 3 Dec | educator | Yes (`printed` 31 runs to 3 Dec). WhatsApp tap not built. |
| N8 W3 | Capture (2,302) | P uploads PDF on site; F3 Drive trigger | scans | code (OpenCV, Textract, Paddle digits) | capture | DB | none | Yes: `read-scan` 30 ok, last 3 Dec; one `drive:` run 29 Sep (only evidence F3 or similar ever ran). |
| N9 W3 | Read, check, learn (6,026) | P (checks), engine on upload | capture, item | code reads/marks; models read_page, read_with_examples, mistake_guess, second reader | item_result, read_correction, notebook, voice lines, lesson level | DB; W4 imports W3 code directly (report_lines) | educator/coordinator checks | Yes (mistake_guess 609 runs to 3 Dec; read_with_examples 198 ok, 403 errors to 21 Oct). |
| N10 W3 | Evidence and graph (721) | DB trigger on confirm; F4 nightly | item_result | code in the database | evidence_event, child_skill_state | DB to N11/N12 | none | States 301, evidence 2,218 to 3 Dec, but `graph_nightly` has never run (flow_run has `graph_rebuild` x2, 18 Sep only). |
| N11 W4 | Class card (179) | P (`engine card build`) | child_skill_state | code (card.py has no model call; workflows.json says "a model for one sentence", not built) | approval, card | DB | educator confirms | Test only (test_class_card). Live use unverified. |
| N12 W4 | Reports and planning (1,460) | P (/children/reports) | graph, evidence | code facts; models parent_report, parent_review(.claims/.home/.mistakes/.skills), parent_note | parent_note (42 rows), report_item | DB; `/reports/send` flag | coordinator approves (9 parent_note approvals, last 2 Oct) | Ran 28 Sep-2 Oct only (277 parent_report ok). Nothing since. Not sent to any parent. |

Not in any step as a block (see §4): timetable-by-lesson K2 pages, materials, stock, money, voice notes (inside N9), attendance, staff.

## 2. The n8n flows (all `active` null in the export; none verified imported)

Rules in n8n/lint.py: no Code node, no prompt text, no secret. It passes all six ("ok — … no thinking, no prompt text, no secrets"). No flow holds logic or a prompt. Good. The issues are elsewhere.

- **F1 build the bank.** Triggers: schedule 06:00 daily; webhook POST `bank/refill`. Nodes in order: GET /bank/coverage?short_only=true -> split one unit at a time -> POST /bank/fill (Idempotency-Key code-difficulty-date) -> POST /bank/review language_review -> POST /bank/review pedagogy_review -> IF not_passed>0 -> email a person -> next unit. Waits for nothing; calls the engine only; model use is inside the engine. Notifies by email, to a **hardcoded personal address** (nimish.shah1989@gmail.com). Auth is `httpTemplatedCustomAuth` with **no credential reference on any node**; F2-F6 use `httpCustomAuth` with a credential. README says httpTemplatedCustomAuth. Inconsistent. Email node has no smtp credential either. Live status: README claims "Live at cloud n8n URL" but that cloud n8n cannot reach `http://engine:8000` (README says a tunnel is needed). Unproven; no `item_generate` since 18 Sep.
- **F2 assemble and print.** Triggers: weekly Wednesday 15:00; webhook POST `week/build` (nobody calls it). Nodes: set class/week/kind (defaults **section 'G2A', kind 'practice'**, hardcoded) -> POST /week/prescribe -> POST /week/assemble -> IF anyone short -> email `$vars.TEACHER_EMAIL` ("teacher": the school says educator) **and stop** ; else POST /week/render -> email "approve before printing". Logic bug: when one child is short, the true branch only emails, so the pack is **not rendered for any child** (connections: IF output 0 -> email only). The email says "Nothing was printed for them" but the whole class gets nothing. Class: inconsistent / half-built. It also hardcodes a default class in the flow, which is a decision outside the engine.
- **F3 read scans.** Trigger: Google Drive folder watch every minute (folder id hardcoded). One node: POST /read/file with the Drive link, key `<fileid>-read-scan`. The engine then fetches the file itself (w3_read/inbox.py:57, an outside call outside adapters). Live: only one `drive:` run (29 Sep). Real scans now come from the website upload.
- **F4 nightly graph.** Schedule 02:30 IST -> POST /graph/nightly keyed `nightly-<date>`. Engine writes flow_run `graph_nightly` (w3_read/nightly.py:21). **Zero rows live.** No notify on failure. The only alarm is checks/watch.py and a watch-live issue.
- **F5 voice cleanup.** Hourly :10 -> POST /voice/cleanup. **Zero rows live.** No notify.
- **F6 timetable suggest.** Nightly 03:10 -> POST /timetable/lessons/suggest. **Zero rows live.** No notify.
- Not built in n8n at all: any W4 flow, WhatsApp, approval taps (workflows.json N7 says so), failure alerts for F4-F6, parent send.

## 3. Is each workflow a block?

Method: AST scan of every `engine.*` import (lazy ones too), 202 modules in `packages/engine/engine`.
- test_layout.py rule: a workflow may import another only via a declared hand-over; may stand on core, assess, adapters, skills. My scan found the **same 23 file-level edges** as workflows.json declares. The map is honest. Wrong-way imports: none by that rule. By the stricter "block" rule they are plenty:
- Cross-workflow calls (all function imports, not rows): W2->W1 12 edges (inventory, question_types, cli_map), W1->W2 4 (educator_gate, library), W3->W1 6 (learned, mistake_guess), W3->W2 6 (library, educator_gate), W4->W3 6, W4->W2 4. Full list = workflows.json "handovers" (23). Cycles: W1<->W2.
- W4 is a block only on paper: card.py/report.py import W2 `focus_paper.home_area`; report_lines.py imports three W3 modules. 
- Shared hidden state: every workflow reads/writes the same tables (`item`, `sheet_instance`, `evidence_event`, `flow_run`); that is the intended hand-on but is **undeclared** per step beyond the `takes/gives` text.
- Lower layers pointing up: `core/mistake_names.py` imports `assess` (allowed by test, since both are LOWER, but core is not "pure base"). `skills/machines.py` imports `adapters/llm`. `adapters/*` import `core` (db, settings) — adapters know the database. `assess` imports nothing outside itself (good, enforced).
- `api/` imports: 90 edges into w2_print, 70 into w3_read, 48 core. Doors call workflow internals directly, no stable surface.
- Import cycles inside folders (GRAPH_REPORT): w3_read legacy<->reading<->second_reader<->external (4-file cycle); w1_bank k2_draft<->k2_replay; skills rules<->rules_choose / rules_skills.
- **God nodes** (graph): `connect()` 493 edges, `one()` 233, `tenant_slug()` 204 (all core/db: any change to the database helper touches everything). By import count: core/__init__ 277, core/db 223, assess/__init__ 198, w2_print/__init__ 150, core/settings 119, api/deps 44, assess/items 40, assess/misconceptions 38, assess/operations 33, core/history 30, adapters/llm 28, w3_read/voice_store 28 (importers), w2_print/educator_gate 22, w3_read/voice_intake 19, w2_print/fortnight_cycle 17. Change risk: core/db, core/settings, assess/items+misconceptions+operations, adapters/llm, educator_gate, voice_store. A change in any of these ripples across workflows; they are the real "shared kernel" and should be named blocks with contracts.

## 4. Outside workflows.json

| Area | Lives in | In workflows.json? | Tested | API reachable |
|---|---|---|---|---|
| Timetable (rules, fill, FET, CP-SAT, live, clash, pickers) | w2_print tt_*/plan_*/fortnight* (39 files, N4); api/routes/timetable*.py (8 files) | Yes, inside N4 | Yes (test_tt_*, 441-line k2_timetable_load). Routes /timetable/week, /period, /activity, /pattern/*, /lessons/*, /order/check, /rules/* : no test names the URL | Yes |
| Materials | w2_print materials_* (17 files, 2.8k lines), api materials*.py | Under N4 only (no step of its own) | test_materials_*, test_catalogue_* | Yes. 0 live rows (PROJECT.md) |
| Stock | core/stock.py, stock_arrived, stock_words; w2_print/stock_buy.py; api/stock.py | **No** (only stock_buy under N4) | test_stock* but **10 /stock/* routes have no test naming the URL** | Yes. 0 live rows |
| Money / claims | core/money_*.py (7 files), skills/spend.py, api money_*.py | **No** | test_money_* (not core). "Risky, no core test: money approve/pay" (PROJECT.md §5) | Yes. /money/queue, /money/send_back no named test. 0 live rows |
| Voice notes | w3_read voice_* (9 files, 1,925 lines) inside N9; api/voice.py | Yes (N9) | yes (test_voice_*); /voice/cleanup (F5), /voice/class-notes, /coordinator-notes, /notes/typed, /observations/correct, /notes/photo, /session-note: no test names the URL | Yes. Switch-gated (voice_switch.py) |
| Curriculum (K2 pages, objectives, edit, history) | w1_bank (27 curriculum/k2 files), w2_print k2_timetable*, w3_read k2_reads; api curriculum*.py, page.py, k2.py | Yes (N1), spread over W1/W2/W3 | Many tests; /curriculum/edit/* (7 routes), /curriculum/page/edit, /revert: no test naming URL | Yes |
| Reports / card | w4_close; core/report.py; assess/cards.py; api card.py, reports.py | Yes (N11, N12) | /reports/lines, /lines/set, /lines/approve, /send, /counts: no test naming URL | Yes |
| Access / staff / people | core staff*.py, people.py, attendance.py; api staff.py, attendance.py; w3_read/staff_grants.py | **No** | test_people, test_roles (core) | Yes |
| Leave, cover, gate, bus, fees, admissions, WhatsApp in/out, payroll | nothing | **No** | n/a | missing (blueprint says "bought or new") |

"No test names the URL" = a substring search of engine tests and web tests for the route's static prefix; some may be tested by calling the function. 49 of 225 routes have none. Routes with no caller anywhere (web src, n8n, deploy): 0 — every route has some caller by the same crude search. The two F1/F2 webhooks `bank/refill` and `week/build` have no caller in the repo outside the n8n JSON.

## 5. Outside services and model calls

- Adapters (engine/adapters, 2,208 lines, 9 files): llm.py, llm_budget.py, ocr.py (999 lines, frozen over ceiling), jev.py, speech (Sarvam), digits, fet, cpsat. These are the sanctioned doors. Exceptions found in §0 item 7. Env-keys read outside adapters: api/deps.py (ENGINE_KEY, fine), api/routes/voice.py:103 (SARVAM_API_KEY presence check), checks/watch.py:132. Minor.
- Model calls: all go through `llm.generate(conn, purpose, …)` which loads `llm.active_prompt` from a DB row. No "You are…" or system-prompt text found in engine/*.py (grep, zero hits). 34 prompt purposes seeded (supabase/seed/prompts.json). That part is clean.
- Evals: `engine eval` EVALS (cli.py) covers parent_report, parent_review, misconception_list, story_shape, mistake_guess, week_skills, language/pedagogy review, item_generate, english_generate, curriculum_map, materials_read, lo_skill_match, statement_match, plan_line_kind. **No eval entry, by purpose name**: legacy_extract (4 code files, 74 live calls, no test names it), question_extract and skill_match (w3_read/external.py: 0 tests, 0 eval, ran Sep 20), read_page, read_with_examples (601 live runs, 403 errors), plan_line_match (22 of 296 errored), k2_page_check/_b, k2_materials_split (these have their own gold/check flow, partially). Class: missing.
- **Dead prompt rows:** `read_cells`, `word_context`, `k2_page_validate` have no code that calls them (grep; only tests/seed). test_settings.py:23 says read_cells and word_context "had a score they did not earn". Class: built-not-used.
- Live model errors worth noting: read_with_examples 403 errors (26 Sep-21 Oct), story_shape 65 errors on 12 Oct, legacy_extract 14.

## 6. Dead or orphaned

- Modules nothing imports (AST, outside tests): `w3_read/stale.py` (only `python -m`; no CLI, no test) — built-not-used; `assess/evaluate.py` (only tests/test_evaluate.py imports it; docstring describes four evaluator kinds, production marking does not use it) — built-not-used; `checks/scenarios.py` (used by tests only; fine); `cli.py` (entry point).
- CLI: 126 commands found; 29 have no test that names them as a string (crude): `ratify`, `week prescribe`, `week assemble`, `week roster`, `timetable go-live`, `curriculum apply-seed/revert-seed/review-sample/fix-list`, `bank relabel/rehome/refill/unclassified/flag`, `curriculum chain-draft/lo-match/stmt-match/map-probe/draft-replay`, `read ink/stencil/tell-pages`, `legacy dedupe/mark-again/show`, `voice expire/replay`, `staff grant`, `live homes`. `week prescribe/assemble` are the commands F2 depends on; they and `go-live` (the one that puts a timetable live) show no test naming them. Some are probably tested through the function.
- 5 stale git worktrees: `.claude/worktrees` = 6.2 GB (5 folders), plus `.loop/wt/*`. Their copies pollute grep results. Not engine code but a hazard for any scan.

## 7. Size and shape

- 3 files frozen over the 400-line ceiling: adapters/ocr.py 999, w3_read/legacy.py 630, assess/items.py 439 (workflows.json ceilings). Largest tests: test_legacy 1,673, test_deploy 1,033, test_ocr 924, test_parent_report 897.
- Complexity ceilings frozen for ~20 functions (e.g. adapters/ocr.py::answers_for C901 28, PLR0915 78; cli.py::eval_ 14/54).
- Type checking: 253 lines frozen in assess/bands.py, 359 in items.py etc. (workflows.json types.frozen).
- Tests: 370 files, 79,131 lines. Only 97 lines in tests/core.txt run on every PR; the rest nightly. Nightly engine shard 2 took 513 s for 245 tests. Skips/xfails: 470 occurrences. 
- Lines per workflow step (declared files): N1 9,582 · N4 9,946 · N9 6,026 · N2 3,537 · N8 2,302 · N12 1,460 · N3 1,216 · N6 912 · N5 833 · N10 721 · N7 477 · N11 179. N1 and N4 hold 41 % of the declared code.

## 8. Code vs PROJECT.md §2 / workflows.json

1. "Outside calls only in adapters/" — false in 3 places (§0.7). inconsistent.
2. "Drive, SMTP, WhatsApp only via n8n" — F3 hands Drive a link but the engine downloads it (inbox.py:57); WhatsApp has no flow; SMTP: the engine sends reset emails? (not checked); n8n is not in the production compose. inconsistent.
3. `core` described as base/settings/history — contains money, stock, staff, attendance, Cambridge fetcher, report. inconsistent.
4. workflows.json `shared.doors` says the front doors are "thin, each command handing straight to a workflow"; api is 5,969 lines and imports 90 edges into w2_print. Not thin. inconsistent.
5. workflows.json N11 says "not built: the sentence per child, the parent note" but `parent_note` prompt, 42 parent_note rows and 9 approvals exist on live. Map is stale. inconsistent.
6. workflows.json N7 and N8 say WhatsApp is not built; live `read-scan` triggers include "WhatsApp Scan" file names (people forward scans by hand). Unlinked.
7. PROJECT.md §5 "Graph not rebuilt on live (#557)": confirmed — no graph_nightly row.
8. PROJECT.md is dated 23 Nov; HANDOFF/blueprint of 4 Dec contradicts "No workflow calls another" (blueprint §3) — the code has 23 direct cross-workflow imports.
9. F2 says "A teacher declared the week"; the school's words rule (CLAUDE.md) bans "teacher" in anything a parent sees; this is internal email, minor. inconsistent.

## 9. What I could not verify
- Whether any n8n flow is imported or active in a real n8n (no access; export files only). The live DB shows no runs from F4-F6.
- Whether n8n cloud can reach the engine (README says it cannot without a tunnel).
- Per-route testing is a substring search, so false negatives are possible. Same for the CLI list.
- Which of the 49 routes with no named test are covered through function-level tests.
- Slow/flaky tests: only the one nightly run was read; no per-test timings.
- I read live `flow_run`/counts only (no names or PII).
