# Audit lane 5: would a professional team respect this codebase?

Read-only audit, 2026-12-04. Judged as a senior engineer on day one. Method: git ls-files counts, `wc -l`, reading CI files, ruff on the engine, a few greps. Secret-pattern hits were counted, never printed.

## Bottom line
The engine is better built than most startup code: lint clean, formatted, typed, 79.5% coverage floor, RLS on every table, sharded CI, a database-first release. The weaknesses are not in the code. They are in what surrounds it: a PUBLIC repository holding a children's-data system, a new-developer path that does not exist, unconfirmed backups, one server, and a document pile that has outgrown anyone's ability to read it.

## 1. First hour: WEAK
- README.md is 11 lines. It lists layout, no commands. No "install this, run this, see this".
- Real setup lives in `.loop.json` (`setup_command`: `uv sync --extra dev && uv run playwright install chromium`) and one line of CLAUDE.md line 60 (Docker Postgres 17 on port 54329 via `bin/testdb fresh`). Web setup is nowhere. `apps/web/README.md` is still the create-next-app boilerplate ("bootstrapped with create-next-app").
- `.env.example` (44 lines) and `apps/web/env.example` (7 lines) exist; two env files with different names, no explanation of which variables are mandatory to boot.
- Vercel `installCommand` is `npm install` (apps/web/vercel.json), not `npm ci`. Lockfile exists, but the install is not forced to obey it.
- Misleading: README points to STATE.md as "what is verified true". STATE.md is 8,601 lines. Nobody can verify it.
- Fix: one 40-line README: prerequisites, 6 commands, expected output. Delete the boilerplate web README.

## 2. Structure: ACCEPTABLE
- Predictable at the top: `packages/engine/engine/{assess,adapters,core,w1_bank,w2_print,w3_read,w4_close,api,checks,skills}`, `apps/web/{app,components,lib,tests}`, numbered migrations. `workflows.json` plus `tests/test_layout.py` fails the build when code drifts from the map. That is a real boundary, enforced by a test.
- Real boundaries: only `adapters/` calls outside services (FET only in `adapters/fet.py`, LLM only in `adapters/llm.py`); database roles split per service (ADR 0046, migration 20261021090000); web may not call `pii.read_staff` (test_roles). These are enforced, not conventional. Good.
- Convention only: "workflow" folders (w1/w2/w3/w4) are by pipeline stage, not by feature. A feature (say timetable) is spread over `w2_print/tt_*`, `w1_bank/k2_*`, `apps/web/app/(app)/timetable`, migrations, n8n, specs/CP-9, docs/notes. 75 files in w1_bank and 75 in w2_print, with `cli_*.py` files mixed in.
- Cross-cutting: `cli.py` at 400 lines is the registry of everything; every feature edits it.
- To make features self-contained: give each feature one folder holding its engine code, its screen, its migrations list and its tests; keep `assess/` and `core/` as the shared base.

## 3. Volume: WEAK on proportion
Tracked files: 4,025 (graphify-out is not tracked). Repo `.git` is 223 MB; working tree about 104 MB.
Lines by kind (tracked): Python 169.5k (engine 70.6k, engine tests 80.3k, rest research/specs/scripts), TS 50.0k, TSX 29.5k, SQL 33.2k, markdown 66.6k, JSON 528.7k, JS 15.0k.
By folder (code only):
- engine 70.6k; engine tests 80.3k
- web `app` 25.2k, `components` 7.5k, `lib` 13.9k, web tests 32.6k
- migrations 18.7k (187 files); `db/schema.sql` 12.7k (a dump of the migrations, generated)
- seed 386k lines (registry.json alone 91.9k; english skill sample 62.2k) is data, not code
- n8n 1.1k, deploy 0.3k
Generated or vendored: `db/schema.sql` 12.7k, `.claude/skills` about 21k lines (impeccable's vendored `modern-screenshot.umd.js` and browser scripts, 15k JS), `apps/web/results.json` and `packages/engine/test-results/.last-run.json` (test output committed), seed JSON 380k+, docs/crosswalk JSON.
Ten largest hand-written files: `research/md_taxonomy.py` 1,163; `tests/test_legacy.py` 1,673; `tests/test_deploy.py` 1,033; `adapters/ocr.py` 999; `tests/test_ocr.py` 924; `tests/test_parent_report.py` 897; `tests/test_k2_draft.py` 849; migrations `cp27_settings_and_history` 838, `cp27_time` 819, `cp27_last_tables` 784; `tests/test_apply_seed.py` 780. Largest TS file is 387 lines. Good: nothing is a monolith.
Where it bloats: 429 engine files, 91 spec folders (`specs/CP-*`, 383 files), 338 notes in `docs/notes`, 129 ADRs, 175 files in `docs/screens`, 57 wireframes. Documentation and process artefacts outnumber product code.
Dead or repeatable estimate (honest): I could not prove dead code; a name-grep is useless here because commands dispatch by string. From the shape: roughly 10-15% of the engine (about 7-10k lines) is one-time curriculum scripts (k2_*, map_*, lo_*, cli_* for single bank-building runs) that could move to a `tools/` folder or be deleted once their output is seeded. `research/` and `.claude/skills` vendored JS (about 22k lines) do not belong in a product repo. Migrations: 187 files is 18.7k lines to build 88 tables; squash to one baseline would cut about 15k lines but is risky and not urgent.
Proportion: 70k lines of engine and 46k of web for a product that is today assessment, timetable, parent reports, a bank and a curriculum chain: heavy but explainable. The test code (112k) exceeds the product code. For a school tool this is large; a day-one engineer would ask why.

## 4. Tests: ACCEPTABLE (strong in volume, thin in shape)
- Engine: 395 test files, 3,436 `def test_`. Ratio tests:code 80.3k:70.6k = 1.14. Coverage floor 79.5% ratcheted up only (pyproject). Pyright runs as a test with per-file frozen counts.
- Web: 244 files in `apps/web/tests`, all Playwright browser tests. There is no unit-test runner (no vitest or jest in package.json). The 13.9k lines of `lib/` (queries, clock, school-clock) are only tested through a browser. Slow, and a bug in a pure function needs a browser to see it.
- Per area, by name reference: assess 11 of 61 files, core 6 of 46, w1_bank 8 of 75, w2_print 6 of 75, w3_read 7 of 58 are not referenced by any test or spec by name. Many are `cli_*.py` doors (cli_read 387 lines, cli_learn 163, cli_legacy 169). Approximate (name grep).
- Risk: code that computes marks and bands lives in `assess/` (10.5k lines, strict typing): good. Code that reads handwriting (`adapters/ocr.py` 999 lines) has 924 lines of test: fine.
- Restating tests: several tests assert the layout map, the migrations list, wording and counts (test_layout, test_school_words, test_roles). They guard drift; they do not prove behaviour. "specs/CP-*" proofs are acceptance checks and are the stronger kind.
- Time: no test run was done (told not to). CI core job is claimed under 10 minutes; nightly runs 12 engine shards and 5 browser shards. Only 82 lines of `core.txt` (97 total with comments) pick the per-change tests out of about 3,400: per-change coverage of engine logic is therefore a small subset; the rest waits until 02:30 IST.
- On every change: core engine list, `@core` browser tests, engine-checks (no DB), web build job. Nightly: everything plus `bin/specs`, issue opened on red.
- Risk: a merge to main can reach live before the nightly finds a break in the non-core tests. Mitigated by migrate/deploy gating on CI, but not on the full suite.

## 5. CI and release: GOOD, with gaps
- 13 workflows (1,797 lines): ci, nightly, migrate, deploy-engine, watch-live (every 10 minutes, opens an issue), rehearse-update-live (dry-runs live changes against a copy), write-reports, curriculum-run, others.
- Order is deliberate and written down (ADR 0074): CI green on main, then migrate.yml applies migrations to live database, sets a `live database` status that Vercel waits on, engine redeploys, site goes live. Checks `main has moved on`. Concurrency set so a merge is never cancelled. This is better than most small teams.
- Rollback: `deploy-engine.yml` has a manual `commit` input to redeploy an earlier commit (goals/p2-live-recovers). Website: Vercel instant rollback (not scripted). Database: no down-migrations and no tested rollback; forward-fix only.
- Environments: one Supabase project (`cornerstone-cloud`, Mumbai) and one engine server. No staging database or staging engine found; CLAUDE.md says "staging" in the loop but I found only `rehearse-update-live` (copy of live schema) as the staging substitute. The PR browser tests run against a throwaway Postgres, not a staging site. WEAK.
- Migrations: 187 files (supabase/migrations), 38 contain drop/delete/truncate words. Truly destructive: `20261002100000_the_old_ladder_leaves.sql` drops `coverage_target` and two columns; `20270125220000_cp27_one_approval_list.sql` drops 5 tables; `20270125250000_cp27_people_and_classes.sql` drops `staff.signin_id`, `child.section`, `child.roll_no` and table `child_move` ("empty, step 1, in this transaction" comment). The cp27 ones show care (checks in the same transaction), but nothing is reversible.
- Edited after release: none shown. The most-edited files (20261225090000_people_and_enrolment: 6 commits) were all on 2026-11-03, before the release. I cannot prove which were live when edited.
- Migration names are future-dated: file names run to 20270220090000 while today is 2026-12-04, and migrations in 2026-12 already exist with 2027 stamps. A migration written now with a true timestamp sorts BEFORE ones already applied; `supabase db push` refuses out-of-order. A time bomb for any new engineer or tool. Fix: pick one clock rule and add a CI check that new files sort after the last.
- Actions pinned to tags (`@v4`, `@v5`), not commit SHAs (one `checkout` pinned to SHA in nightly). `ci.yml` has no `permissions:` block, so it runs with the default token scope. Low risk, easy fix.
- Backups: `docs/backup.md` says Supabase WAL archive is on (2-minute lag), but daily backups and Point-in-Time Recovery length are both "not confirmed" and "No retention length below is known". Nobody has ever done a restore drill from the real project. The Lightsail server snapshot retention is also unconfirmed (docs/notes/CP-24.md). WEAK, and the single most dangerous gap for children's records.

## 6. Security and privacy: ACCEPTABLE on design, WEAK on exposure and compliance
Good:
- Searched the working tree for key patterns (Anthropic, AWS, JWT, private-key, Supabase tokens, passwords in connection strings): no hits. Searched history for added `.env`/`.pem` files: only `.env.example`. History search for `sk-ant-` additions: 0. `.env` is ignored; `data/` (scans) ignored.
- Row level security: 88 tables in db/schema.sql, 88 `ENABLE ROW LEVEL SECURITY`, 264 policies. Names live in schema `pii` (4 tables: child, staff, educator_note, note_claim). Services use separate roles; ledgers are append-only with triggers and revoked update/delete/truncate. Engine API uses a constant-time key check (`api/deps.py`, hmac) and refuses when ENGINE_KEY is unset. Test emails are all `.test`/`.invalid`/`example`; only `admin@cornerstoneschool.in` (4 hits) is a real-looking address in the tree.
Bad:
- The GitHub repository `cornerstonepune/cornerstone-platform` is PUBLIC (`gh repo view`: visibility PUBLIC). It holds the full data model, the server layout, the ssh deploy flow, curriculum content, and 223 MB of history. Watch-live comments already work around this ("the repository is public, so the issue carries only..."). No secret leaked in my search, but a public repo means every future mistake is instantly exposed. Make it private today; this is one click.
- `docs/backup.md`: retention unknown. 
- DPDP Act 2023 for children's data (under 18): verifiable parental consent before processing; no tracking, behavioural monitoring or targeted ads aimed at children; data fiduciary duties; breach notification to the Board and each affected person; erasure on request and when the purpose ends; a grievance officer; (Significant Data Fiduciary tests later). What exists: a `consent` table (given/withdrawn, given_by) and an `access_log` / `who_looked` concept; DPDP is mentioned in two ADRs (0003, 0004) only as a reason for self-hosting. Not found: a retention or erasure routine for child data, a breach procedure, a grievance contact, a parent-facing notice, a record that the consent of a parent (not just "given_by") is verified, a processor agreement list (Anthropic, AWS Textract, Sarvam, Gemini, Vercel, Supabase all receive data; ADR 0004 and CP-10 note Sarvam no-retention letter `false`/unconfirmed). Prompts "get images, not names" is a good rule, but handwriting images of a named child's worksheet are still personal data sent to US vendors.
- Dependencies with known problems: not checked. `npm audit` and `pip-audit` were not run (would need the network and a resolver; I did not install anything). Unverified.
- `.claude/skills` and `.claude` settings are committed; fine, but contain tool config for a public repo.

## 7. Dependencies: ACCEPTABLE
- Python (pyproject): 26 runtime, 5 dev. All floating lower bounds (`>=`), locked by `uv.lock`; one exact (`spylls==0.1.7`, `pyright==1.1.414`). Heavy and risky: paddleocr + paddlepaddle (a large ML stack for digit reading; no Python 3.14 wheel, already broke CI once on 2026-11-05, test_python_pin guards it), opencv-contrib, ortools, boto3, playwright (used in engine to render PDFs). ~135 MB of models fetched at image build.
- JavaScript (apps/web/package.json): 12 runtime, 10 dev; mixed pin styles (`next 16.4.5`, `react 19.2.8` exact; others `^`). `shadcn` (a CLI) and `@types/nodemailer` sit in runtime dependencies; should be dev. `nodemailer ^10` is current. Lockfile present. No JS unit runner.
- Maintenance status of each package was not checked against registries. No obviously abandoned name in the lists (paddleocr is active; `spylls` is a small single-maintainer spell-check port, the smallest risk).
- Licences: FET (AGPL-3+) is installed from Debian as the `fet` package and run as a separate process `fet-cl` via subprocess (adapters/fet.py, Dockerfile line 23). Not linked, not modified, not exposed as a network service of its own: this is the accepted way to use AGPL tools and is fine. Keep the note. Other licences (paddle Apache-2, pymupdf AGPL-or-commercial!). PyMuPDF is AGPL-3 unless a commercial licence is bought. It is imported in the engine (`pymupdf>=1.24`) i.e. LINKED. If the engine's API is ever offered to others over a network, AGPL source-offer duties apply to the engine. Flag to the founder; replace with pypdf/pdfium or buy a licence if the product leaves the school.

## 8. Consistency and habits: ACCEPTABLE
- Code is uniform: ruff check passes ("All checks passed"), ruff format 837 files unchanged, line length 110, imports ordered. Python has 16 `except Exception`, 1 bare `except:`, 70 `noqa`, 6 `type: ignore`; web has 14 `eslint-disable`; only 16 TODO/FIXME across packages and apps. Very clean.
- Comments are long and explain why with dates and names ("Nimish, 2026-11-17: ..."). Useful history, but code comments carry decisions that belong in ADRs and the repo's persons are named in a public repo.
- Commit history: 2,638 commits; authors "Claude" 1,582, "nimishshah1989" 1,007, "Nimish Shah" 49. 2,192 commits since 1 Oct (about 36 a day). Median subject 75 characters, descriptive. A pro team would find it readable but noisy; the same edits are made six times per migration before merge.
- Contradictions found:
  - ci.yml and nightly.yml cite "CLAUDE.md, Rule 14". CLAUDE.md is now 78 lines with sections 0-7; Rule 14 does not exist.
  - Truth order is declared as `assessment-workflow-v1.md` > ARCHITECTURE.md > SPEC.md, yet PROJECT.md is called the "locked blueprint" and `HANDOFF.md` says a "whole-school system blueprint (proposed)" exists in notes. Four documents each claim authority: PROJECT.md, SPEC.md (510 lines), ARCHITECTURE.md (199), STATE.md (8,601), BUILD-ORDER.md (811), DECISIONS-LOG.md (92) plus 129 ADRs. DECISIONS-LOG and ADR folder overlap.
  - README says the repo holds worksheets and Grade 1-4 addition and subtraction first; the product now has timetable, money claims, voice notes, parent reports, a tutor experiment.
  - `.loop.json` points `typecheck_command` at a pytest wrapper around pyright; web has no typecheck script in package.json (`tsc` not run in my pass, node_modules absent so I could not run it).
- Error handling: LLM adapter has retries (`max_retries=6`), timeout, fallback model list from config, a budget guard (`llm_budget.Refused`). Good.
- Logging: engine and web logs not audited for PII beyond a grep for `print/log` of name, email, phone (no hit). `engine-logs.yml` pulls server logs into CI: check what it prints on a public repo.
- Mislabelled files: `apps/web/AGENTS.md`, `CLAUDE.md` in apps/web; `docs/superpowers`, `docs/athena`, `docs/brainstorms`: unclear to a new reader.

## 9. Running cost and operations: ACCEPTABLE
- Runs where: website on Vercel (region bom1); database on Supabase Mumbai; engine on a single AWS Lightsail box (Docker, compose, Caddy) reached by ssh from GitHub Actions; n8n beside it; OCR on AWS Textract; models from Anthropic, Gemini, Sarvam.
- Monitoring: `watch-live.yml` every 10 minutes checks two public doors and opens a GitHub issue that mentions Nimish. No pager, no uptime service (a comment says "an outside uptime service if minutes ever matter"), no error tracker (no Sentry), no log search; logs reach CI via engine-logs.yml.
- Model provider down: fallback models, retries, cost budget refusal, and "code computes every number" so marks do not depend on the model. Reading handwriting would stop; the failure is reported to callers as `LLMError`. Reasonable.
- Server down: single box, compose healthcheck and restart; no second instance; the website's pages that call the engine fail. Recovery means re-running deploy-engine from CI, which needs GitHub up.
- Cost: not measured here; `llm_budget` exists as a guard. No cost dashboard was found.

## 10. Ten things a reviewer raises first, worst first
1. Repository is PUBLIC and holds a children's-data system's design and deploy flow. Fix: make it private (one setting); rotate nothing, none leaked in my search.
2. Backups unconfirmed: daily backup and PITR length "not confirmed", no restore drill ever run on live. Fix: read the Supabase dashboard, write the numbers in docs/backup.md, restore once into a scratch project.
3. No DPDP children's-data package: parental consent verification, erasure and retention routine, breach plan, grievance contact, processor list (Anthropic, Textract, Sarvam, Gemini). Fix: one ADR plus one `engine erase child` command with a test, and a one-page notice.
4. No new-developer path: README 11 lines, web README is boilerplate, setup scattered. Fix: a 40-line README with the six commands.
5. Future-dated migration names (to 2027-02-20 while today is 2026-12-04): new migrations sort before applied ones. Fix: CI check that a new file sorts after the last, and stop stamping ahead.
6. One server, one database, no staging, no pager. Fix: a second tiny staging project or at least an outside uptime check that texts Nimish.
7. Per-change tests are 82 of about 3,400 tests; the full suite only runs nightly, and live deploys follow the core. Fix: make the deploy wait for the previous night's green, or widen core to the top 15 risky files.
8. PyMuPDF is AGPL and is imported by the engine; no licence record. Fix: ADR on licence choice; swap or buy before anything is shared outside the school.
9. Document pile: STATE.md 8,601 lines, 338 notes, 129 ADRs, four overlapping blueprints, broken reference "CLAUDE.md Rule 14". Fix: one index file saying which document wins; archive STATE.md and old notes into `docs/archive/`.
10. Web has no unit tests and no typecheck script; committed test output (`apps/web/results.json`, `test-results/.last-run.json`); `npm install` on Vercel; CI workflows without a `permissions:` block and actions pinned to tags. Fix: add `tsc --noEmit` to CI, vitest for `lib/`, `git rm` the output files and ignore them, `npm ci`, `permissions: contents: read`.

## Could not verify
- npm and Python vulnerability scans (no network resolver run, nothing installed); package maintenance dates and licence strings.
- Real test suite durations (not run); `tsc` result (node_modules absent).
- Whether any migration was edited after it went live (history shows edits only before 2026-11-03 releases, no live-apply timestamps checked).
- The live Supabase backup setting, server snapshots, Vercel and AWS access rules, and whether PII appears in live server logs.
- "Dead code" size: estimate from file shape, not from execution.
