# 0125 — Grades 1–4 gate 0: new columns, guards switched on per rebuilt topic, and the one table as a view

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026: "Yes, start gate 0"). Built on plan/g1-g4-gate0; not on live.
Goal: none — proved by packages/engine/tests/test_g1_g4_guards.py and test_g1_g4_vouching.py (8 in tests/core.txt),
which try each forbidden write. Second pass (same day): a review found holes in the guards; closed below, same migration.
Third pass (same day): the guards protect the agreed model of ADRs 0126-0128 (an objective's home is its topic; it has an
NCF competency or "none" with a reason, and a source it can name; it is one node taught in one or more grades). Every
protection of the second pass is kept; only the rules they protect changed. Same migration, never applied anywhere.
Fourth pass (same day): an outside attack let five rows in on a switched-on topic through the engine's login; closed
below (points 2, 4, 10 and Assumptions), same migration.
Context: docs/loop/notes/curriculum-system-one-page.md; ADRs 0119, 0124, 0126, 0127, 0128.

## Decision
Migration `20270225090000_g1_g4_gate0_structure.sql`. Additive only. It writes no curriculum row and loads no pointer.

1. **Columns.** `learning_objective.replaced_by` and `retire_reason`. `registry_skill.replaced_by` and `retire_reason`:
   a skill with a reason is retired. A pointer needs a reason too, so "retired" has one test. `objective_statement.reason`.
   The relation list gains `prepares` and `none`. A `none` row has a reason, or the database refuses it.
   `misconception.mending_activity` is a foreign key to `activity`.
   `learning_objective.no_source` (boolean, default false): the row's own word that the system made it with no source.
   It is the one column the third pass adds, because what exists cannot hold it: `source` says who made the row
   (school / machine / person) and the engine's edit door (`curriculum_edit.edit_objective`) sets it to `person` on every
   edit, so "made by the system" would be lost the first time an educator fixed a word; `source_text` holds a line's
   words. A row with `no_source` has no `source_text` (a check).
   The proposal kinds gain `lo_statement`: a framework line the place station writes (ADR 0128's chain, step 4).
2. **Maker and checker use the home they already have.** Each link table carries `proposal_id`. `curriculum_proposal`
   holds the maker (`proposer`, the station version), the checker (`validator`) and where it stands (its newest row,
   itself or a decision `about` it). So `learning_objective` gets the same `proposal_id`, and no maker or checker
   columns of its own. A proposal **vouches** for a row only when all of these hold (`internal.vouches`):
   - it is the original proposal, not a decision row, and the database saw it written through the website's or the
     engine's own login role (`curriculum_proposal.written_as`, set from `session_user`, never by the caller);
   - its kind is the row's, and it vouches for what its checker saw, whole. **An objective's proposal carries the row
     its checker checked, in `proposal->'row'`**: a JSON object with every one of `code`, `title`, `subject_code`,
     `topic_code`, `band`, `also_bands` (an array, in the row's order), `kind`, `source_text` (null when none) and
     `no_source`, each equal to the row written (`internal.objective_fields`). A station puts there the row it asked
     its checker about, exactly as it will write it; a key missing, or any field different, and the proposal vouches
     for nothing. `objective_code` or `objective_text` alone no longer vouch. A home link by `lo_skill` with
     `subject_code` = the objective and `skills[0]` = the skill; an activity link by `objective` with `subject_code` =
     the activity (as `map_ledger` already writes them) and the objective named as it is: `objective_code`, if given,
     = the link's objective, and `objective_text`, if given, = that objective's title now (at least one given); a
     framework line by `lo_statement` with `subject_code` = the objective and `framework`, `statement` and `relation` =
     the row's;
   - no other row of the same table carries it: one proposal, one row;
   - it has a maker, and a checker that is not blank and not the maker, or a person's `approved` row about it;
   - its newest row is `auto_passed`, `approved` or `applied`: a later `reverted` or `rejected` row wins.
   No kind of proposal makes a question set's objective (`skill.lo_code`; `skill` has no `proposal_id`), so on a
   rebuilt topic only a person writes it until a station and a kind exist.
3. **Educator-seen is a column, `educator_seen_by` (staff), on the objective and on each link** (`skill.lo_seen_by`
   for the question set's objective). It holds the person who made the row as it now stands: a change with no person
   clears it, a write that changes nothing keeps it, a caller cannot set it. **A person counts only through a door**
   (`internal.changing_person`): the session must have logged in as `app_web` (the website, signed in) or
   `app_engine` (the engine, naming `staff:<id>` in `app.changed_by`) — ADR 0046's roles — and the member of staff
   must be active and of the row's school. The owner's or a superuser's connection — a migration, a script, a chat
   session — is no person whatever it sets, and `SET ROLE` inside it changes nothing (`session_user` stays).
   An educator's own edit on the site reaches these tables through the engine's API (`app_web` has no write on them),
   so it arrives as `app_engine` naming the educator, and counts.
4. **Guards on objectives are on per topic, and only for Grades 1–4.** Two seeded settings: `rebuild.bands`
   (G1–G4) and `rebuild.topics` (a list of `{band, topic}`, empty as shipped). An objective is one node taught in one
   or more grades (ADR 0127): the guards hold for it when its band **or one of its `also_bands`** is in `rebuild.bands`
   and that (band, topic) is in `rebuild.topics` (`internal.rebuild_on`). So moving the band into `also_bands` escapes
   nothing. For such an objective:
   - its home is its topic, exactly one: it keeps a topic, and a subject, and the topic is of its subject;
   - unless retired, it is of kind `academic`: a routine or character row there is refused, even a person's, since
     the competency and source rules hold only for academic rows;
   - if it retires, it has a pointer or a reason; deleting it is refused, so it must be retired instead;
   - unless retired, it ends every transaction (deferred constraint triggers, on the objective and on its framework
     lines) with **exactly one competency line** (ADR 0126): an `objective_statement` row, not `none`, to a statement
     of kind `competency` of the NCF framework, or a `none` row with its reason under that framework. Two
     competencies, or a competency and a `none`, are refused. The NCF framework is named by code in config
     `rebuild.competency_framework` (seeded `NCF-SE-2023`), so a framework added later with rows of kind
     `competency` (a child's-mark or school-list kind) never counts; changing that setting is a person's edit;
   - and with a **source it can name** (ADR 0128), in this order: the school's line (`source_text`), a published
     outcome (a line, not `none`, to a `learning_outcome` or `learning_objective` statement of a framework that is not
     the school's own: NCERT, Cambridge), or `no_source` (made by the system, no source);
   - it is written either with a proposal that vouches for it, or by a person. An update that brings no new
     proposal of its own needs a person.
   Each link to such an objective (`learning_objective_skill`, `activity_objective`, `objective_statement`,
   `skill.lo_code`) is inserted, changed or removed by a person, or inserted or changed with a proposal that vouches
   for it; removing one is a person's edit. A link to an old skill (`learning_objective_skill`) may still be there,
   since children's marks read the old skills, and still needs a proposal or a person; how many there are is no rule.
   **Switching a topic on or off is guarded too** (trigger on `config`): a (band, topic) newly on — an entry added,
   or a band added — is refused while any row there is unclean (`internal.unclean`: a live objective taught there that
   is not academic, has no competency line or more than one, no source, no subject or not its topic's, or any
   objective or link with neither a vouching proposal, as above, nor a person). Any
   pair turned off — an entry removed, a band removed, a row deleted — is refused unless a person makes the change.
   `rebuild.topics` is now `seed_once`, so `engine load` never resets it (it would have switched topics off).
   K1 and K2 are never in `rebuild.bands`, so no entry in the list can reach them. With the list empty, every write
   behaves exactly as before. Today's live rows break these rules (1,569 with no topic; on a fresh build 1,604 of 1,631
   Grade 1-4 objectives have no NCF line).
   A guard that was always on would refuse the seed, CI and educators' edits.
5. **Retiring a skill never loses or orphans a child's evidence. This guard is always on.** A skill with evidence, or
   one that another skill points to, can retire only with a pointer. A pointer must lead to a live skill. So every
   chain of pointers ends at a live skill, and every evidence code reaches one. Evidence rows are never moved:
   `evidence_event` stays append-only, and the old code is read through the pointer. Deleting a skill that has
   evidence was already refused (foreign key). This guard is always on because no skill could retire before this
   migration, so it changes nothing that works today, kindergarten included.
6. **`one_table` is a view, not a table: the sheet's row (ADR 0128).** One row per live academic objective taught in a
   band of `rebuild.bands` (its band or an `also_bands`), single values as columns so the sheet is written from it:
   wording, bands, subject, topic, competency (its NCF codes) and competency_reason (for `none`), source (as named
   above), maker, checker, seen_by, status (the proposal's newest decision). Then counts: activities, question sets,
   and marks (a mark reaches its objective through its question: answer → question → question set, ADR 0128). It
   reads no `pii` table. It is `security_invoker`, as every view here is, and engine and web may read it.
7. **A new mark on a skill retired with a reason alone is kept, never refused, and counted.** Refusing it would fail
   the whole write it is part of (a confirmed paper, a voice note) and could lose a child's mark. Instead the
   scoreboard's E3 counts such marks (target 0); the fix is to give the skill a pointer, which the retirement guard
   allows. Retiring a skill that already has evidence still needs a pointer (point 5).
8. **A person's edit through the engine's door counts as theirs.** The sheet's read-back (ADR 0128) files an edit
   through the engine (`app_engine`, naming `staff:<id>`): an edit to wording, topic and competency that way is
   accepted, and the objective and its line record that person (`educator_seen_by`, `change_log`); the same edit from
   the owner's connection naming the same person is refused. Proved by
   `test_a_persons_edit_through_the_engines_door_is_kept_and_the_same_edit_from_a_script_is_refused`.
9. **Scoreboard** (docs/loop/notes/g1-g4-scoreboard.sql): H2 and H3 read topics (H2: the same words under two topics
   of one subject; H3: an objective whose topic is of another subject). H10 (same words in two grades) is dropped:
   ADR 0127 makes sharing across grades intended. E1, E2, E3, V1 are kept.
10. **A bypass is visible.** A superuser can always disable triggers. Scoreboard V1 counts the rows on switched-on
   topics that `internal.unclean` lists for any reason, each row once (target 0): no vouching proposal or person, a
   second competency line, a competency beside a `none`, a kind other than academic, no source.

## A split (an old skill with more than one new home): open
21 old skills have more than one new home. A single `replaced_by` cannot hold that, and this migration does not try.
Until it is decided, a split skill with evidence cannot retire: the guard in point 5 refuses it, which is the safe
failure. Two ways to hold it, for Nimish to choose before gate 2 retires any skill:
- (a) a pointer table `registry_skill_successor (old, new, rule)`, where the rule says which marks go to which new
  skill. This needs a rule that code can apply to every old mark.
- (b) the old mark follows its objective: each evidence row's objective already names one home skill. This needs the
  mark's objective, which written evidence carries only through its question.

## What this cannot close (said plainly)
- **Anyone holding the engine's or the website's password is a door.** The database cannot tell the engine's API
  from a script or a chat session that logs in as `app_engine` and names a member of staff; nor a station's proposal
  from one such a script writes. The check is as strong as those two passwords (ADR 0101 says the same of `app_web`).
- **Before the first topic is switched on, live must connect as `app_web` and `app_engine`** (ADR 0046). If a
  service still uses the owner's connection, its writes on a switched-on topic are refused (the safe failure).
- **`map_ledger`'s apply does not yet set `learning_objective.proposal_id`** when it makes an objective from a
  proposal's words, so such an objective is vouched for only by a person's later edit. A builder ticket, before gate 2.
- A change to a topic's own `subject_code` is not guarded on a topic already on; `select * from internal.unclean(…)`
  lists the objectives it leaves on another subject. No scoreboard row counts it.
- A superuser who disables triggers, or alters these functions, gets past every guard; V1 shows only the first.
- `no_source` is a claim, not a proof: a vouching proposal or a person can set it on a row with no `source_text`. The
  database checks that a source is named, never that the named one is true; the checker and Nimish's unit approval do.
- `one_table.marks` is proved only at 0 (no mark in the test build reaches an objective); its path is the one ADR 0128
  names. Unverified with a real mark.

## Not done here, on purpose
- `teaching_card` and `behaviour` are not created. Nimish has not decided them.
- No pointer of the 244 → 72 map is loaded, and no curriculum row is written. Rows come from stations, not sessions
  (ADR 0119).

## Assumptions (unattended session, recorded here)
- Third pass: the job named "H13" for the cross-grade row; the scoreboard has no H13, and the row ADR 0127 makes
  intended is H10 ("same words in two grades"), so H10 is the one dropped.
- Fourth pass: a competency is a `framework_statement` of kind `competency` of the framework named in config
  `rebuild.competency_framework` (NCF-SE-2023). The framework table's own `kind` (national / international / school)
  cannot tell NCF from NCERT, so the code is a seeded setting, not written in the guard. Unset, no objective has a
  competency line, so nothing on a switched-on topic can be written (the safe failure).
- Fourth pass: "subject" in the row a proposal carries is `subject_code` (the guarded column), not the display
  `subject`. A retired row may keep a non-academic kind on a switched-on topic (the rules it would skip do not hold
  for retired rows); un-retiring it is refused. A `none` row may point at any statement of such a framework (its level or
  curricular goal), since a `none` row says no competency fits. The stage rule (Foundational for Grades 1-2,
  Preparatory for 3-4) is not checked here.
- A published outcome is a `learning_outcome` or `learning_objective` statement of a framework that is not the
  school's; an NCF competency is the competency line, never the source. The school's syllabus is `source_text` until
  it is loaded as a framework (one-page note, "Sources").
- A change of `topic_code` is not written to `change_log` (the existing trigger keeps no topic column); the person is
  recorded in `educator_seen_by`. Not changed here.
- The educator's edit path is the engine API with `staff:<id>` in `app.changed_by` (as `curriculum_edit` does).
- A person's `approved` row about a proposal is its checker when `validator` is blank (the ledger's needs-person path).
- `probe.py`'s control "row with a passed proposal" is now refused, on purpose: its proposal names no row and was
  written by the owner's connection. The legitimate form (named row, written as the engine) is the first insert of
  `test_a_passed_proposal_vouches_only_for_the_one_row_it_names`. Probes 6–9 are refused at their first step for the
  same reason; their link and switch steps are proved by the copies in test_g1_g4_vouching.py.

## Why
The brief's gate 0 passes when "a test tries each forbidden write and the database refuses it; K1/K2 screens
unchanged; E1, E2 hold". Each rule is a database guard, so no caller can skip it. The switch is a seeded row, not a
constant in code, so a topic is switched on in a reviewed change once its scoreboard rows are at target.
