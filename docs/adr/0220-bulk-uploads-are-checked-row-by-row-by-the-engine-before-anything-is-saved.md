# ADR 0220: bulk uploads are checked row by row by the engine before anything is saved

Date: 2026-12-12 · Status: accepted (Nimish asked for bulk CSV uploads and approved the four, 12 Dec 09:16 UTC)

Goal: none — a way in for data the forms already take, proved by `packages/engine/tests/api/test_bulk_routes.py` and
`apps/web/tests/u220-bulk-upload.spec.ts`.

## Context
Staff key many rows by hand that already sit in a spreadsheet: a term's stock count, the materials catalogue, a month of expenses,
a unit's objectives and activities. The fee upload (ADR 0151) showed a shape that works: template, a check of every row, then save.
Its rules lived in the web; four more uploads that way would copy the forms' rules a second time, and drift from them.

## Decision
- One engine runner, `engine/core/bulk.py`. An upload is a `Kind`: its columns (the ones that must be filled first), a `start` that
  refuses a person who may not do this at all, and a `one` that does a row with the same domain function the form calls
  (`stock.count`, `catalogue.make`, ...). Both steps run every row:
  - `POST /bulk/{kind}/check` runs them inside a transaction that is always rolled back, each row in its own savepoint, and answers
    a verdict per row: ready (with what it will do), needs a choice, already recorded, or can't be saved (with the reason, the
    engine's own words);
  - `POST /bulk/{kind}/load` runs the rows the person kept, with their choices, in one transaction: if any row no longer passes,
    nothing is saved (409) and the page says which row.
- At most 500 rows a file. The web (lib/csv.ts, components/bulk-upload.tsx) only reads the CSV, shows the verdicts and sends back
  what was kept; it judges nothing.
- Each upload has a template (`<page>/upload/template`) whose two sample rows are made up: the repository is public.
- Stock count: for a person who keeps a store (`stock.keeps`). Catalogue: coordinator or above (`catalogue_category.may_set`); an
  existing item's empty fields are filled, a filled one is left as it is and the row says so; every fill is kept in history.
- Expenses (`/money/upload`): each row is filed by `money_claims.submit_claim`, as the claim form files it, into the same
  approval queue, without a bill (one is added to the claim afterwards). Date, amount, vendor and note must be filled; the
  category may be left out. A `Kind` may give a `hint`, worked out at the check outside its rollback: for expenses it is the
  category suggested from the vendor and note by the school's words (config `money.category_words`, seeded once, then the
  school's to edit; whole words, a word inside a longer matching one counts for nothing). A note whose words all name one
  category is sure: the row is ready, its category chosen and changeable in the preview. Any other row waits for a pick from
  the school's own categories. The save never guesses again: the page sends the chosen category of every row. The approver may
  still change it. A row with the date, amount and vendor of a claim already recorded, or of a row above it, waits for "Load
  anyway".
- A model for the notes the words leave unsure (prompt `expense_category`, scored before it is active, rule 7) is a later
  change; until it is seeded and active, `expense_category.suggest` asks no model.
- Curriculum (`/setup/curriculum/upload`, two tabs: Objectives and Activities; the Upload tab on Curriculum's row of tabs):
  only a coordinator (`educator_gate.sees_all`, the same gate as editing the curriculum, CP-70), asked before a file is chosen
  (`POST /bulk/{kind}/may`, the kind's own `start` in a rolled-back transaction). Objectives need grade, subject, unit and title;
  activities need grade, subject, strand and name, and may be tied to one to three objectives by code. A row with no code is new
  and gets the next upload code of its grade, `LO-<grade>-U###` or `ACT-<grade>-U###`: a run of numbers no loader, ledger or
  machine writer uses, so a reload never meets it. A new objective is a person's (`source = 'person'`) and a new activity's
  history names the coordinator, so a reload never changes either. A row that names a code fills only the empty fields of what
  is there, each fill one history row; a field that holds something else is left (it is changed on its own page, where the
  change can be read and undone) and the row says so. The same title (objective, same grade and subject) or name (activity,
  same grade) waits for "Load anyway". Titles and words keep the school's rule on words (`school_words`).

## Consequences
- A rule changed in a domain function changes the upload with it: no second copy to forget.
- A check costs a full dry run of the rows (500 rows is the bound); the page waits up to two minutes for it.
- Screens: design/wireframes/SO-bulk-upload.html, the Claims page's link to it (S40-money-claims) and Curriculum's Upload tab (drawn, waived for approval by ADR 0142 until Nimish signs it).
