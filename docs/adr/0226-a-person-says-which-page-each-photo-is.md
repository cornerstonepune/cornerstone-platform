# ADR 0226: a person says which page each photo is, and what a scan needs is said in a teacher's words

Status: accepted (Nimish 14 Dec 2026: "yes do it asap", to plain words and a one-click "whose page is this?" on each unread page)
Goal: goals/scan-pages-say-whose.yaml

## Context
Nimish sent two photos of Assessments › Files read lately and asked what it was about. The lines were the engine's own:
"not read — which pages of CSB5C8DC these are could not be told apart", "no code could be read on the page", "pages 2, 3
and 4 of 4 are not in this file: scan them and send them to be read". A teacher could act on only one of them.

Read on live (file `PDF Gallery_20261207_102421.pdf`, 12 copies):
1. Four G1 papers were found by their code and not read, because the photos could not be placed on the paper's pages
   (`placing.placed` returned None). Nothing let a person say the order, so they sat unread for a week.
2. The "whose page is it?" buttons (goals/ux9a) did not work. Neha gave page 4 to G1 roll 5 on 14 Dec; the run kept her
   word and the file was read again, with page 4 still nobody's. `sorting.give` looked the child up by the id as kept in
   JSON (text) in a dict keyed by the id as psycopg reads it (a UUID): never equal. The tests passed UUIDs both sides.
3. A page with no code was said twice: once with its picture and buttons, once as "Copy 2 (page 4): not read — …".

## Decision
- **The given page is read.** `sorting.give` compares ids as text. A test gives the id as the run keeps it.
- **A person says the page order.** A copy the engine cannot place is kept with `unplaced: true` and `of` (the paper's
  pages). `POST /read/run/{id}/order` takes `{code, pages: {file page: paper page, 0 = not this paper}}`, keeps it on
  the run (`result.ordered`, like `given`: no migration) and reads the file again. `copies._placing` takes a person's
  word over any measuring, when it covers every photo the copy now holds. A page named twice is read from the later
  photo, as a page scanned twice already is. Refused in words: a copy that does not wait, a photo left unsaid, a page
  number the paper does not have, a file being read.
- **Plain words, each thing once, the way on beside it** (web only; the engine's reasons stay on the run as they are):
  no code → picture, "Whose page is it? Tap the child."; order unknown → each photo with a page picker, the scanned
  order already chosen, "Save and mark this paper"; page missing → "Upload the missing page" (Upload papers; a paper
  split across two files is already read as one); scanned twice → "The later scan was used; nothing to do", not in
  alarm colour. "No assessment of yours" becomes "Another educator's assessment".
- **Who may:** as giving a page is: whoever put the file in, or sees the child the paper is (the child read from the
  run, never from the form), with the `assessments` right and the `papers` decision.

## Consequences
- Old runs have no `of`: the page asks `sheet_instance.key.pages` by code, only for copies that wait (one small query).
- A person's order is trusted over the engine's measuring. A wrong order puts answers on the wrong questions; the
  Check page (S22) shows each answer on its photo, and "Read again" after a new word replaces the reading.
- Not done: the photos are drawn small (60 dpi). If page numbers cannot be read at that size, draw them larger.
