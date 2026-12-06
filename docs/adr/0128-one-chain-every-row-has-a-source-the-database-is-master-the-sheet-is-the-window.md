# 0128 — One chain, every row has a source; the database is the master and a Google Sheet is its window; marks follow their question to an objective

Date: 2026-11-30. Status: the sheet and the marks are asked for by Nimish (30 Nov 2026: "a parallel spreadsheet ... a very transparent outlay ...
any changes done there then starts getting reflected into the database"; "it essentially starts becoming a window which is where it's a very easy
interface for someone to make an edit, to remap or something, and then the database gets changed accordingly"; edit access "with very reserved set
of people"; "the current 1862 ... once we finalize the copy, they just get remapped against the certain set of objectives, which is then very
clearly attributed"). Which side is the master: he said "I'm not able to make this decision", so it is the coordinator's technical call, below.
The chain itself (docs/loop/notes/curriculum-system-one-page.md) he has built on but has not said yes to in words; it stays proposed there.
Goal: none yet — written with the tickets, after his go.

## Context
The work kept changing shape and was sorted by hand (Nimish: "parsing codes, band-aids"). Live, 30 Nov: all 1,862 marks sit on 12 broad skill
codes (Addition 724, Subtraction 424, Word problems 270 ...) and 33 rung codes; none points to an objective; 0 of 155 question sets has an objective.
Every mark does carry the answer it came from (`item_result_id`, 1,862 of 1,862), so it can be attributed through its question.

## Decision
1. **The database is the master.** It can refuse a bad row, keeps who changed what, and children's marks hang on it. A sheet can do none of these.
2. **One Google Sheet is its window and its edit lane.** One row per objective, single-value fields as columns; links on their own tabs; sources
   and the held list as tabs. Written from the database. A change made in the sheet by a named editor (a short list, held as seeded rows) is read
   back and filed as that person's edit through the engine's door; gate 0's guards accept or refuse it; the row's status says which and why.
3. **Marks are never rewritten** (`evidence_event` is append-only). A mark reaches an objective through its question: question → question set →
   objective. Placing the question sets is a step of the same chain, run after a unit's objectives are approved. Screens then read that path.
4. No session sorts, rewrites or maps curriculum by hand or by a one-off script. Sources go in by one loader; everything else is the chain.

## Consequences
- New pieces: a Google Sheets adapter (none in `engine/adapters`), the editor list, the read-back job. n8n only triggers it.
- Gate 0 (ADR 0125) is the door the sheet's edits use. Verified 30 Nov on a clean database: 14 own tests, core 237 passed 2 skipped, 17 of 17
  probes refused or counted, each of its 11 triggers switched off in turn turns a test red. It still guards "one home skill" and must be reworked
  to ADR 0126 (one topic; a competency or none) before it is pushed.
- Not checked: whether Google names the editor of each cell reliably; if not, an edit is confirmed by a named editor before it is filed.
