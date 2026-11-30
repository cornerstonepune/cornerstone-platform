# The curriculum system on one page

PROPOSED 30 Nov 2026, waiting for Nimish's yes. On his yes it becomes ADR 0128 and replaces the top of
g1-g4-consolidation-brief.md and the 13-station list in curriculum-workflow-spec.md. Until then nothing is built from it.

## The one rule
Nothing is in the map unless it carries three things: where it came from, which prompt version wrote it, which checker passed it.

## Three layers
1. **Sources**: loaded as they are, never edited. The school's syllabus lines, the NCF competencies, the NCERT outcomes. Proposed home: the table
   that already holds NCF (`framework_statement`), with the school's syllabus as one more published list. No new table. To confirm in planning.
2. **The map**: written only by the workflow. Topic, then objective. Each objective points to its source (`objective_statement`), has one topic, and
   one NCF competency or "none" with a reason (ADR 0126).
3. **What hangs off the map**: edges (ADR 0127), activities, questions, teaching cards. Later, through the same chain.

## Where an objective may come from (fixed order)
1. A school line. 2. A published outcome (NCF or NCERT) the school has no line for. 3. Neither: the workflow writes it and the row says
"made by the system, no source". Nothing else. Recorded on the row today: maths 350 of 402, Hindi 234 of 277, English 213 of 236, science 134 of 149,
computing 58 of 88, Marathi 26 of 43, home science 25 of 117, global perspectives 17 of 110, art 9 of 122, PE 0 of 24 (live, 30 Nov).

## The chain, the same for every subject
1. **Load sources** (code): one loader, one format. No session reads or sorts a sheet by hand.
2. **Write** (prompt): for each source line, the objectives inside it, one thing a child can do each. A two-part line gives two. An event or a
   project gives none, with the reason.
3. **Fill gaps** (same prompt): a published outcome with no objective gets one, its source being that outcome.
4. **Place** (prompt): one topic; one competency or "none".
5. **Check** (a second prompt that never sees the first one's reasoning, plus rules in code): pass or refuse.
6. **Publish** (code): passed rows go in; the database refuses any other row (gate 0).

## One prompt = core + subject sheet
- **Core**, the same everywhere: what an objective is, the output form, the school's words, split, event, never invent.
- **Subject sheet**, one seeded row per subject: its topic list, its published list used as the exam, 30 to 50 worked examples (source line →
  objectives), its own rules (maths: say the number range; Hindi: akshara and matra).
A new subject is a new sheet. No code change.

## Stops (ADR 0124)
A row gets two attempts, then goes to a held list. A unit gets two prompt versions, then comes back to Nimish. No score bar is chased.

## A unit is clean when
Every source line is accounted for (objectives, or "not an objective" with a reason); every objective has a source or says it has none; one topic
each; no repeat; the checker passed each; evidence marks unchanged (1,862). Nimish approves the unit, not its rows.

## The sheet (asked by Nimish, 30 Nov: "a parallel spreadsheet ... a very transparent outlay ... any changes done there then starts getting reflected into the database")
PROPOSED shape, waiting for his answer on which side is the master:
- One Google Sheet. Tab 1: one row per objective; the single-value fields are columns (wording, grades, topic, competency, capability, source,
  made by, checked by, seen by, status). Activities, question sets and edges are counts there and one row per link on their own tabs.
  A Sources tab (as loaded, read-only) and a Held tab. The row shape is the `one_table` view gate 0 already drafts.
- The database stays the master. The sheet is written from it. A cell a person changes is read back, filed as that person's edit through the
  engine's door, accepted or refused by the same guards, and the row's status says which, with the reason.
- Why not the sheet as master: 1,862 marks hang on these rows; a sheet cannot refuse a bad row or a deleted one; September's import was a sheet
  copied once into the database.
- Not built: no Google Sheets adapter exists in `engine/adapters`. Not checked: whether Google names the editor of each cell reliably.

## Already built, reused
The two machines every station runs on (`engine/skills/machines.py`), the shared prompt frame (`supabase/seed/skills/_frame`), 11 seeded stations,
the scoring command, the proposals table. Not built: the source loader, the subject sheet, the place station, publish.

## Parked until Grade 1 and Grade 2 maths objectives are approved
Edges, teaching cards, activities, questions, behaviours, the screen. units/g1-maths/sort.md (private) is example material for the maths sheet,
not output.
