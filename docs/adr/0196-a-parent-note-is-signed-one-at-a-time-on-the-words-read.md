# ADR 0196: a parent note is signed one at a time, on the words read

Date: 2026-12-09. Status: accepted (Nimish, 9 Dec 2026). Amends ADR 0182 items on approval ("one-tap Approve all").
Goal: none — a rule, proved by `packages/engine/tests/holdout/test_note_signature_hidden.py` (the database refuses),
`packages/engine/tests/test_assessment_note.py` (engine and HTTP) and `apps/web/tests/u186-assessment-note.spec.ts` (the page).

## Context

ADR 0182 put an AI-written note for parents on every child's assessment report. An educator could edit it, ask for a
part to be reworded, approve it alone, or approve the whole class with one tap. The writer's prompts were never
switched on: the first eval (9 Dec, Actions run 48218523541) held 104 of 117 notes to their facts. Reading the passing
drafts, a person found three faults the checks let through. The model guessed the child's sex ("He solved", "Let him
count"). It sent parents to a classroom tool the class may not use ("counting in tens on a 100-square"). Some next
steps were filler ("keep practising").

Nimish, 9 Dec 2026: "the educator can never bulk approve parent reports; the interface should force them to open the
report and explicitly approve there; like a digital signature in some way. so it should act as a proper validation
mechanism. dont switch off the capability. switch it on for educators to start using."

He had already ruled, on 24 Oct 2026, that no page offers approve-all (`workflows.json` `ux.approveAll`, u62). The class
report's "Approve all notes" button broke that rule.

## Decision

1. **There is no approve-all for parent notes.** The class report's button, the server action and the engine route
   `POST /assessment/{key}/notes/approve-all` are removed. The class report says how many notes are signed and how
   many are waiting to be read and signed. Each child's row opens that child's note.
2. **A signature is one educator, one note, the exact words.** On the child's report, the educator ticks "I have read
   every line of this note, and it goes to <child>'s parents in my name", then presses "Sign this note". The request
   carries the sha256 of the note's stored words, as the page showed them.
3. **The database holds the rule, not only the page** (migration `20270317090000_note_signature.sql`, trigger
   `assessment_note_signed` on `parent_note` rows with an `assessment_key`):
   - `approved_at` is set from the database clock. `approved_sha` must equal sha256 of `body`, or the signing is
     refused ("the note changed since it was read").
   - Only the child's newest note of the assessment can be signed (newest by time written, then id).
   - One signature per transaction: the trigger stamps `approved_xact` with `pg_current_xact_id()`, which no caller can
     set or reset. A second signature in the same transaction is refused, whether it comes in one statement over many
     notes or a loop.
   - A note is never inserted already signed.
   - A signed note never changes: its words, its `lines`, its id and its signature are frozen (only `sent_at`,
     `channel` and `updated_at` stay open, for a later send). A change is a new row, a
     new version, and it needs its own signature.
   - A signed note is never deleted while its child and school exist. Erasing the child or the school still removes
     it by cascade.
   - Who, when and which version also go to the append-only `approval` list, as before (`approval_from_stamp`).

   What the database cannot prove is that a person read the words. The page asks for that, with a required tick. What
   stops bulk approval is that no route or page signs more than one note. A script that committed once per note would
   get past the transaction rule, and someone with owner access can do anything. Neither is used. The rule binds
   every path the school's code takes.
4. **Code refuses the eval's faults before an educator sees them** (`w4_close/note_words.py`, `check`): any he, she,
   him, her, his, hers, himself or herself, and any classroom tool or method (100-square or hundred chart, number line,
   ten frame, base ten, abacus and the like) that a mistake's `in_class` words, the school's own, do not name. A number the facts do not hold was already refused
   (`parent_check`). Filler next steps are told to the model (prompt v2) but no code check catches them yet. That is
   recorded as a known gap.
5. **Prompt `assessment_note` v2** is v1 with the tone example no longer saying "he" or "him", and the new "Never"
   lines. It is seeded inactive and scored with `engine eval assessment_note --version 2` on live data. Whichever
   version scores better is then switched on (Nimish's go, 9 Dec). The bar of "all held to facts" is waived by him for
   the switch-on: a note that breaks its facts is still never kept, and nothing reaches a parent unsigned.
6. **Re-mapping.** A note's facts are re-computed every time it is read. When they differ from the facts it was written
   from, the note is out of date, can't be signed, and "Write the missing notes" writes it again. When questions are
   linked to objectives (ADR 0195), the facts will carry each part's objectives (next ticket). Every unsigned note then
   goes out of date and is written again from the new facts. Signed notes stay as signed.
7. **Parents see a signed note on the Progress tab** (Nimish, 9 Dec 2026, 07:21 UTC, decision card: "Yes, once
   signed"). The door is `pii.parent_assessment_notes(parent, child)` (migration `20270317100000`). It returns the
   parent's own child only, only with the child's consent on record and the data register unchanged (as a sent report
   needs), and only the newest signed note of each assessment, so a newer draft never shows. It returns the words
   only, never the facts. The page puts the child's first name in for [child]. Nothing is sent by WhatsApp or email.

## Consequences

- An educator signs each child's note after reading it: about 25 signatures per class per assessment.
- Tests: `tests/test_assessment_note.py` (signing, the new checks, HTTP), `tests/holdout/test_note_signature_hidden.py`
  (the database's refusals), `apps/web/tests/u186` (tick and sign on the child's page; no approve-all on the class page).
- u62's "no page has an approve-all control" passes again.
