# Second check (code layers): nine claims, tried to disprove

Read-only. Nothing changed. Looked in: database migrations and seeds, engine, site, CI and deploy files, workflows.json, PROJECT.md, HANDOFF.md, ADRs, the audit notes. Live database was NOT queried (see end).

## 1. Roles barely enforced on the site. Verdict: PARTLY (the claim mistakes a decision for a gap)

Where the rule really lives, three layers:
- Database row policies. `access_role_group`, `access_reach`, `access_table` are rows (migration 20270120100000, lines 36, 50, 63); `internal.apply_conventions()` (line 344) turns them into the `web_rule` policy for `app_web`. `staff_sees` (migration 20261222090000, line 55) is the one function behind every list and link (apps/web/lib/reach.ts:20-100). ADR 0101 records it.
- Site server actions. `deciding()` and `mustBeMine()` (apps/web/lib/decides.ts:65-74) run before every write.
- Engine refusals. Money roles are rules in a config row (engine/core/money_rules.py:101 `can`); the engine returns 403 (api/routes/money_queue.py:46-55).

The "yes to everything" in `mayUse` (apps/web/lib/access.ts:22-25) is a recorded founder decision, not an oversight. The file's own header (lines 4-10) quotes Nimish, 22 Oct 2026: keep all features for educators and coordinators, "don't differentiate". Source file: goals/ux9c-one-role.yaml. `/across` open to all staff is stated in its header too (across/page.tsx:12, "Every member of staff opens it").
"15 roles": the seed has 13 roles (migration 20261225090000:362-375). The site knows two (coordinator, other) in `mayUse`, but the database knows all 13 and maps them to 3 groups.

Five actions, what stops a plain educator:
1. Approve a paper: `approveNextPaper` (growth/actions.ts:52): `deciding("home_papers")` lets them in (by decision), then `mustBeMine` (decides.ts:72) refuses a class they do not see via `staff_sees`. Row policies also hide the child's rows.
2. Approve a parent report line/report: `approveParentReport` (growth/actions.ts:91): same two checks. Engine `parent_report.approve` (w4_close/parent_report.py:200) needs a named approver and the newest report. The database trigger `approval_checked` (migration 20261208090000:133-155) makes a second approval someone else's, and `parent_note_sent_when_approved_twice` (:157-169) blocks sending without two people.
3. Approve an expense: the engine alone. `money_claims.approve` via POST /money/approve checks `money_rules.can(...,"approve")`; refusal is 403. An educator without the rule is stopped here, not on the site.
4. Move a child: `moveChild` (growth/[id]/move-actions.ts:19) refuses non-coordinators with `mayUse("move_child")`. This is the one place where the site alone holds the check: the SQL function `move_child` (migration 20261220090000:49) does not check role (its own comment, line ~115, says "the coordinator check is the website's"). Real, small gap, and it is documented in the migration.
5. See another educator's class: database policy `web_rule` plus `staff_sees`; the site cannot widen it. ADR 0101 "Known limits": a backstop, not protection against someone holding the `app_web` password.
Already recorded in: access.ts header, ADR 0073, ADR 0101, PROJECT.md line 28.

## 2. "Site goes around the engine, 107 files use lib/db". Verdict: PARTLY

Count is right: 107 files import `lib/db`. But direct reading is the designed model: ADR 0046 (separate `app_web` role, "the website reads every table in public"), ADR 0101 (row policies), PROJECT.md line 28. The site also calls the engine in 62 files (`engineSend` etc.) for work that needs it.
Writes: only 10 of the 107 contain a literal insert/update/delete: setup/curriculum/actions.ts, skill-sets/[code]/actions.ts, children/assessments/[key]/actions.ts, .../[roll]/mark-action.ts, .../[roll]/actions.ts, lib/password-links.ts, lib/web-errors.ts, lib/queries-calibration.ts, lib/feedback.ts, lib/auth.ts. The rest read, or call a database function (e.g. `move_child`). ADR 0046 limits the site's writes to a short list by grant; 18 grant lines to `app_web` name 11 tables (approval, assessment_name, calibration_review, class_topic, config, password_ask, question_type_approval, read_correction, sign_in_failure, skill_set, staff_note, web_error). So the real question is "are those writes ok", not "does it go around". ADR 0046 allows reading and the listed writes; nothing forbids it.

## 3. "No n8n on live, so nightly rebuild and voice deletion do not run". Verdict: PARTLY

Facts that hold: the live server file `deploy/compose.server.yml` has only `engine` and `caddy` (no n8n). Only `deploy/compose.yml` (pilot) has n8n. F4 calls `/graph/nightly`, F5 calls `/voice/cleanup` (n8n/workflows/f4-..., f5-...). I searched deploy/, .github/, bin/, engine for cron, systemd, scheduler: nothing else calls those two endpoints. GitHub schedules are only `nightly.yml` (02:30 IST, the test suite, not the picture rebuild) and `watch-live.yml` (every 10 min). No other job does them.
What softens it: (a) the child skill picture is also updated by a database trigger on each confirmed answer (audit file 2, N10), so "nightly rebuild" is a catch-up pass, not the only path. (b) Voice recording is off by default (`voice.recording_enabled` false, supabase/seed/config.json:997; "a missing row is off", "she uses the form, and no recording is kept"). If it is still off on live, there are no recordings to delete. NOT verified on live.
Retention rule: raw audio and transcript deleted 48 hours after receipt (`voice.confirm_within_hours`; engine/w3_read/voice_intake.py `cleanup`, docs/backup.md "Retention beside the voice promise", data_register `observations` row). The rule is written; the trigger for it is n8n only.
Already recorded in: PROJECT.md:198 (open question: "Is n8n hosted, and where?"), n8n/README ("Not live until imported"), audit files 0 and 2, HANDOFF.md line 8.

## 4. workflows.json declares no start/owner/approver; undeclared code; N4 size; 23 imports. Verdict: PARTLY

- Numbers: N4 lists 62 files and 9,946 lines (counted). Correct.
- "23 imports between workflow folders": workflows.json `handovers` has exactly 23 entries, each with a written `why`. My count of actual import lines was 22 (one may be a lazy import); tests/test_layout.py:84 fails if an import is not declared. So these are declared and enforced. The w1_bank/w2_print two-way link is declared both ways (w2_print to w1_bank 9, w1_bank to w2_print 2). Whether the loop is good design is a fair question; it is not hidden.
- "No start, owner or approver": each step has `who` (e.g. N1 "code drafts, a person approves"), `built` (live or not), `takes`, `gives`, `screens`, `commands`. There is no named owner person and no single `starts` field. PARTLY right.
- Money, stock, attendance, staff code in engine core: 2,700 lines (core/money*.py, stock*.py, attendance.py, staff*.py, cli_money, cli_staff). Not named in workflows.json (grep finds no core/money entries). They sit inside the declared shared folder `core`, whose description does not mention them, so the map is out of date for them. PROJECT.md lists them (screens S40-S48, tables). Correct that it is "about 3,000" is slightly high: 2,700.
- `ceilings` (400-line limit, frozen list) is a declared limit. N4 is large because it is the big step, with frozen exceptions.

## 5. Outside calls outside adapters; prompt evals; dead prompts. Verdict: PARTLY

- Calls: engine/w3_read/inbox.py:57 (`urlopen`, a Google Drive file link it built), core/cambridge.py:40 (fetch of the Cambridge PDF), w1_bank/english_words.py:97 (downloads a pinned spelling dictionary). Also engine/checks/live.py:63 (Supabase logs API). So four, all confirmed outside `adapters/`. The fetch of the dictionary and the Cambridge reader are one-off/setup loaders (cambridge.py docstring: import for docs/crosswalk). inbox.py is a live path.
- Prompts: `engine eval` scorers (checks/evals.py `BY_VERSION`) cover generate, story_shape, curriculum_map, materials_read, lo_skill_match, stmt_match, plan_author. Of the six named: `legacy_extract` has scores recorded in ADR 0019 (v2 55.6%, v3 59.3%, v4 63.0% against a bar of 97%; v4 is active); `skill_match`, `question_extract`, `read_with_examples` are active in the seed with no scorer in `BY_VERSION`; `read_page` and `plan_line_match` are inactive (v1, active false). Nothing I could read in the seed shows scores per prompt; the database may hold them (unchecked).
- `read_cells`, `word_context` (and `read_page`): seeded `active: false`, no code calls them. tests/test_settings.py:23 says an active prompt no code asks for is a failure, so inactive is the allowed state. ADR 0006 lists them as designed prompts. `word_context` was replaced by templates (ADR 0010). Not a live defect. Recorded in audit file 2 line 83.

## 6. Wireframes, duplicate pages, tables, forms. Verdict: HOLDS (counts), PARTLY (the "problem")

- 56 approved screens in design/approved.json (read with the Read tool); 56 wireframe files. 26 contain exactly the line "Built. Placeholder." (counted). Correct.
- Two child pages: PROJECT.md:74-76 lists S13/S14 `/children/[class]/...` as the current ones and S15 `/growth/[id]` as "Older child page (frozen)". Likewise S27 `/library` is "Older question bank (frozen)" (PROJECT.md:88). workflows.json `ux.frozen` lists both and `ux.about` says "A page leaves this list when it is built on the shared blocks; nothing joins it", a ratchet. So the two-pages duplication is known and marked. I found no dated plan or ADR to retire the older page.
- 15 files use a raw `<table` (counted, app + components), 79 files with `<form`, and the shared `Form` imported by 2 (login, setup/blocks/samples). Counts correct. Recorded in the `ux.frozen` list (partly) and ux-rules; no ADR plans a clean-up of forms.

## 7. DPDP: no delete/expiry, breach plan, grievance contact, processor list. Verdict: PARTLY

Exists: `consent` and `data_register` tables (migration 20261209090000), seeded from supabase/seed/data_register.json: 11 entries in a parent's words, "a lawyer's draft to check". Voice recording: 48-hour deletion is built (engine `cleanup`). An access log (`access_log`) and names confined to the `pii` schema (PROJECT.md). External systems are listed in PROJECT.md:26 (Claude, Gemini, PaddleOCR, Textract, Sarvam, n8n, Drive, SMTP, WhatsApp); that is a list of processors in effect, not a legal register.
Does not exist (searched docs, ADRs, engine, site): a child-data delete or expiry routine (the register says for 10 of 11 kinds "While your child is at the school. How long after they leave is for the school to decide."), a breach plan, a grievance contact. DPDP is mentioned only as future work in docs/school-os-council-2026-09-26.md:525,566 and docs/notes/orchestration-handoff-2026-10-22.md:91. So the claim is right on the four items; wrong to say nothing exists.

## 8. Backups, restore, one server, monitoring. Verdict: PARTLY

- docs/backup.md (2026-11-09): Supabase WAL archiving read from `pg_settings` (archive_mode on, 2-minute archive timeout). Daily backups, point-in-time recovery, and Lightsail snapshot retention are "not confirmed". A restore drill WAS run on 2026-11-09, but on a test database via pg_dump/pg_restore, not from a Supabase backup. So "never tested" is true for Supabase's backups, not for the method.
- "Standby" in PROJECT.md line 22: it is ADR 0089, a temporary second engine container started during a deploy so there is no 502 gap (deploy/switch.sh). It is not a failover server or a backup. Verdict unchanged: one server.
- Practice environment: `.loop.json` lines 87-89 have empty `staging_*` commands. There is `rehearse-update-live.yml`, which rehearses data steps on a copy of live made in the runner. That is a rehearsal of data changes, not a staging site.
- Monitoring: `watch-live.yml` every 10 minutes runs `engine live watch` on the server, checks the two public doors, opens/updates/closes a GitHub issue that mentions Nimish (file comment lines 1-6 says an outside uptime service if minutes ever matter). Claim correct.

## 9. PyMuPDF is AGPL. Verdict: HOLDS on the facts, NO decision recorded

Used in 12 engine files, imported directly (not a separate process): w3_read/sorting.py:15, lineup.py:32, placing.py:13, copies.py and others; declared in packages/engine/pyproject.toml:17 (`pymupdf>=1.24`). Used to read page images of printed papers and scans. I found no ADR or note on it. By contrast FET (also AGPL) has a recorded decision (docs/notes/CP-71-timetable-builder-design.md:722, "separate program, never linked"; audit file 5). The repository is public (`gh repo view`: PUBLIC), which narrows the practical source-sharing risk but is not a decision by itself. I am not a lawyer; a licence choice is Nimish's call.

## Could not check
- Live database: whether voice recording is on, whether `flow_run` has zero n8n rows, per-prompt eval scores held in the database, whether Supabase daily backups or Lightsail snapshots are on.
- Whether the 22 vs 23 handover import difference is a lazy import (did not trace).
- Which repo licence applies, and the legal effect of PyMuPDF under AGPL.
