# 0129 — The chain's first slice (Grade 1 maths): where sources live, the subject sheet, the two stations, the run, and how the window knows the editor

Date: 2026-11-30. Status: planning decisions, unattended session (no product question was open to Nimish). Each is the
smallest choice that builds ADRs 0124-0128 as written; none changes them.
Goal: none — proved by the seed tests of docs/loop/tickets/g1g4-1.md to g1g4-7.md.
Context: docs/loop/specs/g1g4-chain-g1-maths.md; docs/loop/notes/curriculum-system-one-page.md.

## Decisions
1. **The school's syllabus is one more framework, no new table.** Framework `CS-SYLLABUS` (kind `school`). A tab's term
   is a `strand` row (text "Term 1" as written, `note` = the tab's name), a unit a `substrand` row under it (`printed_code`
   = the school's Sr. No), a line a `learning_objective` row under its unit, `ord` its place. All carry `level_code` = the
   grade (G1) and `area` = the subject code (NUM). A published list (NCERT's Foundational outcomes under each NCF
   competency, a private copy) uses the same format. ADR 0125's guard already treats a `school` framework's line as no
   published outcome, so nothing there changes.
2. **A line's code is its words and its place**: `<grade>.<subject>.<first 10 hex of sha256(parent chain texts | text)>`
   when the source prints no code. Re-ordering changes `ord` only. A changed word is a vanished line and a new one,
   which is what "exactly as written" means. A line the newest load no longer holds is reported on every load and
   never deleted or changed.
3. **One format, one loader**: a JSON file (`supabase/seed/sources/README.md`). A tab's cells (a CSV download, or the
   Sheets API's `values.get` once the window exists) become that file by `chain_sources.from_grid` with a seeded layout
   (columns, bullet mark), never by a person or a session sorting it.
4. **The subject sheet is one `config` row per subject**, key `chain.sheet.<SUBJECT>`: the exam (a framework, level and
   area of loaded statements), the subject's rules, its worked examples, and the stage's competency framework. The
   topic list is the subject's `topic` rows, never a second copy. A station is given the sheet as part of its inputs (the
   writer sees inputs as they are), so no frame or machine changes.
5. **Write is a new skill, `objective-write`**, on the WRITE machine, its standard started from `learning-objective`'s.
   The existing skill keeps its contract, gold, planted-bad and smoke unchanged (the old `lo-write` run reads them). The
   new contract returns a list of zero or more objectives, or "none" with a kind (event, project, not a skill) and a reason.
6. **Place is one new skill, `place`**, on the CHOOSE machine, asked twice per objective: once for its topic (options:
   the sheet's topics), once for its NCF competency (options: the stage's competencies of the sheet's competency
   framework, or none with a reason). The contract allows at most one choice. `skill-link` is not used (ADR 0122).
7. **The checker never sees the maker's reasoning**: `machines` gives the validator the output without the keys a
   skill's `lists.json` names as `reasoning_keys`.
8. **Answer keys are derived by code from loaded rows, never written as files of answers.** Place: each NCERT
   Foundational outcome is a case whose answer is the competency it is printed under (its `parent_code`). Write: a
   case is a school line or an NCERT outcome, and its answer is only what the source itself states: a line under the
   school's own "Additional Exposure" heading is a project (none); an NCERT outcome is one objective. A key row that
   cannot name the loaded statement that makes it true is refused. Planted-bad cases are made by code from a true
   case by a named change (swap to a sibling competency; join two outcomes into one objective; drop the number range).
9. **The run publishes through gate 0's door**: its writes are made in a session logged in as `app_engine`, each row
   with a proposal that vouches for it (maker = the station's version, checker = the checker's version). The command
   refuses to publish from any other login. It never writes `rebuild.topics`; switching a unit on is Nimish's approval.
10. **Attribution in the window comes from Google's own access control, not from a guess.** Google's documentation
    gives no editor per cell: the Sheets API's `CellData` holds values, formats, notes and similar, no editor; a Drive
    revision is "a revision to a file" whose `lastModifyingUser` is "the last user to modify this revision"; an Apps
    Script edit event's `user` is "the active user, if available (depending on a complex set of security
    restrictions)", and its email "returns a blank string" when policy forbids. A protected range, however, names who
    may edit it ("editors: The users and groups with edit access to the protected range"; an unbounded range "is
    considered a protected sheet"). So the window has one tab per named editor, protected so only that editor (and the
    engine's service account) can write it; the main tab is protected for the engine alone. A change read back from
    an editor's tab is that editor's, by Google's enforcement. Not `warningOnly` (Google: "editors are ignored").
11. **Google client**: `google-auth` (Google's, maintained) for the service account's token, and `httpx` (already
    installed) for the two REST calls. Not `google-api-python-client` (a large discovery client for two calls), not
    `gspread` (a third-party wrapper). No Google client is installed today.

## Assumptions (recorded because the session was unattended)
- The seams under test are the stations' functions with a stub asker, the loader's function, the build command's
  functions, and the database. No test calls a model.
- The Grade 1 maths topic list does not exist yet (`topic` holds 6 maths topics: no money, shape, time or measure).
  See HANDOFF "Blocked": the build code is not blocked, the first real run is.
