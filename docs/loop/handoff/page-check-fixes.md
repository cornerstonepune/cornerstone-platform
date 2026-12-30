# The page check's fixes (thread "Fix issues the page check finds")

- 29 Dec 2026, Nimish on a family's fees: the Fee column was far too wide while the child's name broke over four lines. One thread now walks every page against 72 checks, this one fixes what it finds, a release at a time.
- **A table's column is as wide as what it holds** (`apps/web/lib/column-width.ts`, used by `components/data-table.tsx`): read from the cells' own words. A page's `width` is now the least a column takes; leave it out unless the cell draws no words (a picture, a form). Only a column of sentences takes the room that is left. `like` lines up two tables that stand one under the other.
- A family's fees say whose they are and what for once over the table where every line is the same, and in columns only where the lines differ.
- Words on tags and tiles start with a capital (CSS, so the words themselves and what a test reads are unchanged). A date in a table reads "01-Jun-2026", its hyphens no longer pushed apart. A row's buttons have a heading, Actions.
- `docs/ux/polish-check.js`: what looks careless though nothing is broken. Run it in a page's console: `__polishCheck(window)`.
- Next: one date format, one class name everywhere, page tops at one height, then the single pages.

## Release 2 (same pull request)
- `/growth/[id]/map` could not load on live for a child with many answers: `graph_objective_states` planned its join over every child (9 s, limit 7 s).
  `childMap` (lib/queries-child-map.ts) now reads the child's answers first: 0.1 s, the same rows (261 rows of 60 made-up children compared). The database
  function is unchanged; a later migration can give it the same shape and the page can go back to calling it.
- One date form (`lib/week.ts` `DAY_MONTH`, `dashed`), one class name (`lib/grade-said.ts` `classSaid`: "Grade 1 Gurukul", never "G1 Gurukul").
- A page the menu lights has no button at its foot (u51's own rule); deep pages and pages with no menu line keep "Back to ...".
- Phone cards: one label and value a line, everywhere (globals.css, the end of the phone card block).
- Roles grid: the first column stays in sight (`tableClass="pin"`). Sign-off: the objective picker no longer stretches its table.
- Not checked here: the Sign-off tables with real picks (the made-up school has none); look on live.

## Held from now on
- `tests/u324-said-one-way.spec.ts` reads the code: a date made by hand in another form fails, in TypeScript and in `to_char`; a class is said one way.
- `docs/ux/polish-check.js` runs on every page of the pull request walk (`layout-sweep.mjs`). Nine certain rules stop a change (a word broken in the middle,
  a date or class in another form, a heading off its column, sister tables out of line, more than one title, a heading with no capital, a raw date, a wrong
  plural). The rest are counted in the walk's log.
- `lib/column-width.ts`: a few words that need more room than the page's own width get it.

## Second pull request (30 Dec)
- **What every row says alike is said once** (`apps/web/lib/same-on-every.ts`, used by `components/data-table.tsx`): five rows or more with the same words in a column, and the table says
  "The same on every row: Subject: English" above itself and gives the room to the columns that differ. Never the first column, a number, a sorting heading, a cell with something to press,
  or a column marked `keep`. Page check 9 found this on 24 pages.
- One page top: a page built by hand on `PageHeader` (refusals, report card, home assessment) has the same title bar as every other.
- Small headings are no longer in capitals; `tests/u325-said-once.spec.ts` fails one that is.
- Figures beside a button stand as tall as the button, number then word.
- Held for a pull request of its own, because they sit in the money and rights folders: parent fee lines in date order, "End this role".

## Third pull request (30 Dec)
- A phone card draws no line for a value nobody has, also where the cell draws its own empty box (`app/globals.css`).
- `b-stickbar` (`components/blocks.css`): a bar at the foot of the window stands above the phone's menu; `tests/u326-foot-bars.spec.ts` fails one pinned by itself.
- A strip of choices is as wide as its words, and a shut fold standing alone too: neither draws a full-width empty band.
- A span of three days or more says days only (`lib/tickets.ts`), a cut message ends at a whole word, and unsent alert emails are one fold under a ticket's story.
- The guide's names for a fortnight and a class are in `docs/frontend/screens.json` (`guide.title`), not the drawing's example names.
- A page's own column width is the least a column takes, never the most (`lib/column-width.ts`, `fit`): longer words ask for their longest line, and the table grows to it, up to the page, before anything wraps. `tests/u328-room-before-wrap.spec.ts`, and on the drawn pages rule 4b of `docs/ux/polish-check.js`, which fails the staging walk.
- On a phone card the state takes the room of its tag and the title the rest, not half each.
- A missing class name is no words, never a page that fails (`lib/grade-said.ts`, `components/grade-chip.tsx`, `tests/u329-no-class-yet.spec.ts`): it had taken Reports down.

## Fourth pull request (30 Dec)
- A list of up to 50 rows is never split into pages (`components/data-table.tsx`, `WHOLE`), and a column that says one thing on every row is said once, in words, above the table.
- One rule a class: `.b-pair` was written twice in `components/blocks.css`, and the second one squeezed the fee window's table until its tags and buttons were cut. The second is now `.b-formside`; `tests/u330-one-rule-a-class.spec.ts` fails a class written twice.
- `lib/signer.ts`: who signed is a person's name, never an e-mail address.
- A page has no button at its foot that only goes back: the arrow at the top does that.
- One file box on forms (`FileDrop`, now also for a picture kept by the page), in place of the browser's bare "Choose File".
- Adding a person opens in a window, like every other Add.


## Fifth pull request (30 Dec)
- `wide` no longer stretches a table whose columns can all be measured (`components/data-table.tsx`): it is their sum and a sixth more. It still means the whole page for a column nobody can measure. `tests/u331-no-stretched-table.spec.ts`.
- `lib/column-width.ts`: words only a screen reader hears take no room, a column of buttons keeps the page's width, a cell the page draws itself is measured by its value, and a few words up to 16 rem ask for one line.
- On a phone the second and third row of filter choices wait behind More filters, unless one is chosen (`app/globals.css`).
- Search: a name that starts with what was typed comes first, and the surname is shown (`lib/search.ts`).
- A parent's child chip is lit only on a page about one child, not on Fees or Receipts.

## Sixth pull request (30 Dec): the last of the night, with the money, parent and roles pages
Shared parts:
- `lib/column-width.ts`: beside a sentence, a short column keeps no more than its own words use, and on a full page a few words stand on two lines so the sentence is not the one squeezed (`needs`, `tight`; page check 197). `docs/ux/polish-check.js` rule 2b fails the walk when one column runs to three lines while others have room for it.
- `components/drop-zone.tsx` FileDrop is the only file box (documents, notices, playbooks, attendance, a parent's screenshot); `tests/u332-one-file-box.spec.ts` holds it.
- `app/globals.css`: a row's buttons are always shown. Until now they waited for the pointer, so the column read as an empty one.
Pages:
- Class report: children who each hold a paper of their own share one grid a level, not fifteen cards a child; the title is "Class report" and the topic is the link back.
- What a parent owes is listed by its date. "End this role". "Clear the hours". Cambridge's words are not cut at 80 letters. The tab and the title both say "Not taught yet".
- What the class did this week: one way back, in the path (`workflows.json` lists the page's tags). An upload page's `stage` is gone (`lib/bulk-kinds.ts`).
Left, with the reason: Families stays one list on a phone (Nimish: no pages). The same level sentence twice on a skill page belongs to two skill groups, each changed on its own.

## Seventh pull request (30 Dec)
- `lib/column-width.ts`: of several sentences on a full page the longest has the room (Assessments: Topic, not Progress); a reason under some rows' tags is measured as the sentence it is (a family's fees); a table with a box to type in keeps its state columns' widths.
- Check the answers: a mark pressed straight after typing could be lost. Leaving the box saved the words, the Result column grew, and the button moved between the press and its release. The press now keeps the box, and `press` in `check-rows.ts` saves the words before it marks. `u136` and `u331` hold it.
- Check the answers: the heading is "Fix reading"; the line above the table already says to fix it only if it is wrong. A tick or a sentence gives its four buttons a wider column.
- `docs/ux/polish-check.js` rule 2b adds up the spare room of all the other columns.
- A lesson, an activity, a skill and a child's map say a class through `classSaid`.

## Eighth pull request (30 Dec): the closing round
Staff pages:
- Check the answers: a sentence's four buttons stand in one line under its row (`extras.expand`), so Question has their room and no row is three buttons tall. Tests reach them by `tr.under`.
- Curriculum map: on a phone each grade is a card, not a table cut at the right.
- The Studio says first and second signature, automatic, AI, sign-off (`stepWords`, `components/chain-strip.tsx`); "gate", "code" and "the machine" are builders' words. The data keeps its names.
- Filter tags too long for one line are a list to choose from (`components/filter-bar.tsx`, `LINE_OF_TAGS`).
- Ask is under My day, where its box is, with the right its page always checked (`lib/page-rights.ts`).
- Search says a class once. Someone with one role has "all from Educator" said once. A role loaded with the school names no giver. A chat page, or a fortnight with no notes, says it is empty once. Of the pages waiting for a name on Upload, only the first has the dark Save.
Parents:
- Daycare hours show two decimals, the number the fee is worked out on (2.75, not 2.8). The UPI Copy button stays beside the address.
Left, with the reason:
- 10, the empty half of My day: Nimish's choice.
- 70, a test entry on the live list; 165, the same parent twice: live records, changed only with Nimish's yes.
- 153, both fee cards red: his own words of 24 Dec (red when some of it is due now), with "Later" beside it.
- 152, Home lights the first child: Home shows that child's next day.
- 158, 4 of 15 right in green: the colour is the skill's state by the school's rule, which weighs the latest papers; the count is of all of them.
- 93, 106, the rolls missing and a paper's name: seven tests hold those words; a paper's three names need one decision on naming.
- 119, Show after two dates: loading after the first date would lose the second.
- 169, windows mark the fields that may be left empty, not the ones that must be filled: one rule, kept.
- 48, 87, 126, 134, 188: kept on purpose, as said before.
- 50, 77, 94, 96, 100, 101, 103, 105, 149, 154: looks only, nothing cut or wrong; for a later pass on those pages.

## Ninth pull request (30 Dec): what saving and sending showed (198 to 213)
Parents:
- 198: a payment being checked leaves the amount to pay on Home, Fees, the UPI links and the pay link, all from `lib/parent-due.ts` (`u333`). The fees themselves keep their amounts, with what is being checked and what is left said under them. No balance moves: only the office's Accept does that.
- 206: a payment waiting to be checked is said on the family's page, and is a row under Waiting on you for whoever checks payments (`paymentsToCheck`, `lib/day-counts.ts`).
- 207, 208: on paper every table takes the page's width (`components/blocks.css`, `@media print`); a report's table breaks between rows and nothing prints over the foot line; the skill map is not cut.
Staff:
- 199: My jobs has one count, `waitingOnMe`. 200: adding a person says when no email could be sent (`sendFirstLink` answers whether mail is set up).
- 201: a person never reads a model's or a key's error; `NO_ANSWER` in `adapters/llm.py`, the reason stays in the run's row.
- 202: a leave request has its own button. 203: a claim's Approve wakes a second after the claim opens, so a double press cannot approve the next one.
- 204: a move says classes through `classSaid`, and a first class is "No class" to the new one. 205: Copy link copies as it makes the link.
- 209: `components/keep-typed.tsx` puts back what was typed when a form is refused (leave, a payment); it is kept in that tab alone. A file must be chosen again: a browser allows no other way.
- 210, 211, 212: typed marks are called typed; a child's tile is never narrower than a name; a 1:1 has the path every page has.
Left, with the reason:
- 213: `app_engine` may not read `internal.whatsapp_left`. It is a change to the live database, so it waits for Nimish. The live engine uses another role and works.

## Tenth pull request (30 Dec): the last looks
- 111: a panel's tabs sit close and go on to a second line before one is cut; a date in the staff panel never breaks. 43, 139: the timetable's own box style leaves the shared filter alone, and no empty band stands above the first rule.
- 109: a sentence that stands in more than one group of a skill says which group it is; 214: Subject is said once over the table when every row has the same.
- 199: My jobs has a Later tag, so its tags add up to All. 216: on the parent's form "All of it" is the choices above it added up.
- 207, 208: on paper the skill map stays on its heading's page, no heading ends a page alone, and a sum keeps to one line.

## Eleventh pull request (30 Dec): the points Nimish gave his go-ahead on, and the rest of the list
- **213**: the engine may send a parent message as its own role (ADR 0332, migration 20270629090000). Two rights were missing, not one: counting the WhatsApp chats left, and marking
  a message sent. `internal.apply_conventions()` takes update away from any table whose statement trigger calls `internal.forbid_change`; a table kept only from TRUNCATE uses
  `internal.forbid_truncate`. Proved by `test_messages_as_the_engine.py`, which sends as the role itself.
- **10, 11**: My day is two halves: his jobs, counted by kind, and what waits on him; beside them what is due now. A question says whose it is, or the day it was asked.
- **91, 93, 106**: a paper has one name (ADR 0333, `paperNameExpr`): the educator's, else the title printed on it, else what it tests. Its kind is said beside it. u334 holds it.
- **69**: the question bank's tabs keep their counts, from the last ten minutes. **96, 100, 103, 105, 107**: AI draft said once, the console's own colours, plain words, percents.
- **99**: the scan takes the room beside the answers on a wide screen. **101, 207**: on paper a sum stays on one line, a heading never lies over a row, no shadows.
- **132**: on a phone the first paper starts at 365 px (400 before): the search and More filters share a line. **151**: one card before the daycare form, no amber box.
- **155**: a page with a way back above its title has no button at its foot; u51's rule says so. A class's copies are one list, not pages of ten.
- **70**: the practice test report is closed, not erased: the database never removes a staff report (ADR 0242), and its GitHub issue is closed.
- Left on purpose: **154** (Clubs is sentences, held to a reading width; Receipts is a table, as wide as its columns), **50, 77, 94, 149** (looks only).
- **Nightly of 30 Dec** (52657015999): 17 browser tests still described the pages as they were before the night. Each was read: every one asked for something changed on purpose
  (a date as 1-Dec, a list no longer cut at ten, a column said once above its table). They now ask for what is there.
  `test_finance_bank::test_only_an_owner_reads_or_explains_money_out` failed too: see the twelfth pull request.

## Twelfth pull request (30 Dec): the bank test
- `test_only_an_owner_reads_or_explains_money_out` failed 8 of 8 on a fresh database and passed on an old one. The test was wrong, not the bank: `rows.a_person` makes a coordinator
  without a `staff_role_grant`, `my_reach('staff')` counts grants only, so the list of accounts was empty. A database the browser tests have used adds the grant by itself
  (`test_fixture.on_staff`), which hid it. The test now gives the grant. On live all three coordinators have theirs.
- To judge an engine test that fails only at night, build a fresh database first (`bin/testdb`).

## Thirteenth pull request (30 Dec): what the live re-check of the eleventh found
- **217**: a long step of the path is cut inside its link (`crumbs.tsx`); cutting the link itself had taken away the shape that keeps the steps on one line.
- **218**: beside the answers, the page numbers of a paper of five pages or more have a line of their own, so no tool is cut; on a phone many numbers scroll inside the page.
- **15**: on Assessments the Topic asks for 15.5rem, given by Progress and Next, which had room; Skills shows three lines before it is cut. At 1440 px with the menu open
  a name of 60 letters stands on two lines; one of 72 on three.
- **219**: "91of 97". `:only-child` does not see a bare number beside an element, so the words took the figure's own size with no space. `stat-tile.tsx` now says which it is. u335 holds 217 and 219.
