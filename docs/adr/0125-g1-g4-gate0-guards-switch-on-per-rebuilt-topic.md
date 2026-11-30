# 0125 — Grades 1–4 gate 0: new columns, guards switched on per rebuilt topic, and the one table as a view

Date: 2026-11-30. Status: accepted (Nimish, 30 Nov 2026: "Yes, start gate 0"). Built on plan/g1-g4-gate0; not on live.
Goal: none — proved by packages/engine/tests/test_g1_g4_guards.py (in tests/core.txt), which tries each forbidden write.
Context: brief docs/loop/notes/g1-g4-consolidation-brief.md sections 4, 5 and 7; ADR 0119; ADR 0124.

## Decision
Migration `20270223090000_g1_g4_gate0_structure.sql`. Additive only. It writes no curriculum row and loads no pointer.

1. **Columns.** `learning_objective.replaced_by` and `retire_reason`. `registry_skill.replaced_by` and `retire_reason`:
   a skill with a reason is retired. A pointer needs a reason too, so "retired" has one test. `objective_statement.reason`.
   The relation list gains `prepares` and `none`. A `none` row has a reason, or the database refuses it.
   `misconception.mending_activity` is a foreign key to `activity`.
2. **Maker and checker use the home they already have.** Each link table carries `proposal_id`. `curriculum_proposal`
   holds the maker (`proposer`, the station version), the checker (`validator`) and whether it passed (`status`). So
   `learning_objective` gets the same `proposal_id`. It gets no maker or checker columns of its own.
3. **Educator-seen is a column, `educator_seen_by` (staff).** `change_log` already records who changed a row, but only
   for updates of some columns, never an insert. The database sets the column from the person making the change, using
   change_log's own rule (`app.changed_by`, or whoever is signed in). A caller cannot set it.
4. **Guards on objectives are on per topic, and only for Grades 1–4.** Two seeded settings: `rebuild.bands`
   (G1–G4) and `rebuild.topics` (a list of `{band, topic}`, empty as shipped). For an objective whose band is in
   `rebuild.bands` and whose (band, topic) is in `rebuild.topics`:
   - it has at most one home skill;
   - it keeps its topic and its subject;
   - if it retires, it has a pointer or a reason; deleting it is refused, so it must be retired instead;
   - it is written either with a proposal that a maker made and a checker passed, or by a person. An update that
     brings no new passed proposal counts as a person's edit and needs a person.
   K1 and K2 are never in `rebuild.bands`, so no entry in the list can reach them. With the list empty, every write
   behaves exactly as before. Today's live rows break these rules (290 objectives with two homes, 1,569 with no topic).
   A guard that was always on would refuse the seed, CI and educators' edits.
5. **Retiring a skill never loses or orphans a child's evidence. This guard is always on.** A skill with evidence, or
   one that another skill points to, can retire only with a pointer. A pointer must lead to a live skill. So every
   chain of pointers ends at a live skill, and every evidence code reaches one. Evidence rows are never moved:
   `evidence_event` stays append-only, and the old code is read through the pointer. Deleting a skill that has
   evidence was already refused (foreign key). This guard is always on because no skill could retire before this
   migration, so it changes nothing that works today, kindergarten included.
6. **`one_table` is a view, not a table.** It has one row per live academic objective of a band in `rebuild.bands`. It
   shows: skills (an array, so a second home stays visible until it is fixed), framework links with relation and
   reason, activities, question sets, the mistakes on its skills with their mending activity, the source, the maker,
   the checker, whether it passed, and educator-seen. It reads no `pii` table. It is `security_invoker`, as every view
   here is, and engine and web may read it.

## A split (an old skill with more than one new home): open
21 old skills have more than one new home. A single `replaced_by` cannot hold that, and this migration does not try.
Until it is decided, a split skill with evidence cannot retire: the guard in point 5 refuses it, which is the safe
failure. Two ways to hold it, for Nimish to choose before gate 2 retires any skill:
- (a) a pointer table `registry_skill_successor (old, new, rule)`, where the rule says which marks go to which new
  skill. This needs a rule that code can apply to every old mark.
- (b) the old mark follows its objective: each evidence row's objective already names one home skill. This needs the
  mark's objective, which written evidence carries only through its question.

## Not done here, on purpose
- `teaching_card` and `behaviour` are not created. Nimish has not decided them.
- No pointer of the 244 → 72 map is loaded, and no curriculum row is written. Rows come from stations, not sessions
  (ADR 0119).
- A new mark written to a skill that retired with a reason alone is not refused. That would be a guard on
  `evidence_event`, which every grade writes. Open until a skill is first retired.
- Whether an objective's subject matches its topic's subject is not checked (brief S4). That is a separate retirement
  of the `subject` text.

## Why
The brief's gate 0 passes when "a test tries each forbidden write and the database refuses it; K1/K2 screens
unchanged; E1, E2 hold". Each rule is a database guard, so no caller can skip it. The switch is a seeded row, not a
constant in code, so a topic is switched on in a reviewed change once its scoreboard rows are at target.
