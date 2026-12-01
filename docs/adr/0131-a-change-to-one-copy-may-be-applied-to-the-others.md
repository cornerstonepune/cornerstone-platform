# 0131 — A change to one child's copy may be applied to the others of one paper for all

Date: 2026-12-01. Status: proposed (Plan, unattended; takes effect when Nimish approves S21-assessment and
S22-check-answers). Covers items 3, 4 and 6 of the feedback of 1 Dec 2026. Tickets: `docs/loop/tickets/paper-edit-many/`.
Goal: none — proved by the tickets' tests (T1–T7), written on their seed branches once the screens are approved and #967 merges.

## Why
An educator made one paper for all for a class, then fixed it before print one copy at a time: 24 edits over about
80 minutes, one question removed or added per click, and at the end five different papers were approved for what was
meant to be one. Three things made that happen (main f729d3f13):
- A copy loses one question per click: `edit_paper.remove` passes one id (`w2_print/edit_paper.py:186`) and
  `POST /paper/{qr}/remove` takes one `item_id` (`api/routes/paper_edit.py:55`), although `_edit` (`:142`) already
  makes one new code and one history row for any list.
- Nothing carries a change from one child's copy to the others; each copy is edited by hand.
- Class practice and class assessment copies cannot be edited at all: the list offers Edit only for `kind = 'focus'`
  (`children/assessments/[key]/copy-columns.tsx:66`); class kinds show "Change the level before print".

## Decision
1. **Remove several (item 3).** Tick questions, one bar says "Remove N questions", how many stay, and which skill and
   level would be left with no question, before the click. One new code and one history row for the whole change. The
   fewest (`assessment.min_questions`) turns the button off with the reason. The per-row Remove goes: one way to
   remove, and the bar says the cost before the click (the old button needed a second step to say it).
2. **The question to the others (item 4).** After a remove of several or an add on a copy of one paper for all, the
   page asks "Apply the same change to the others?". Every child whose copy can take it is ticked and free to untick;
   the others are listed unticked and off, each with its reason in plain words: printed, given out, answers uploaded,
   no longer holds a question removed, already holds the question added, would fall below the fewest or pass the most.
   "Not now" changes nobody. Item 4's rule was put to Nimish as the recommendation and taken as accepted by their words
   "You have my go for everything, so just go ahead and start doing stuff, whatever is required." (1 Dec 2026).
3. **The same change, read by the engine.** The change applied is the SAME questions removed and added, read by the
   engine from the first edit's own history row (`history.keep(..., ("sheet_instance", qr, "edit_paper"), ...)`,
   `edit_paper.py:166`: `removed`, `added`, `at_position`), never sent by the browser. The browser sends only the new
   code the first edit made and the codes ticked. Each other copy gets its own new code and its own history row,
   which names the edit it follows.
4. **Where an added question goes on a copy whose order differs:** at the same number as on the first copy
   (`at_position` of the edit's own history row); on a copy shorter than that, at the end.
5. **All or none.** One request is one transaction (`api/deps.py:2`). The engine locks every ticked copy in id order
   (as `maker.make` locks children, `maker.py:120`), checks them all, then makes them all, rendering with one
   Playwright as `maker.make` does (`maker.py:125`). If any ticked copy can no longer take it (printed, given,
   uploaded, edited since, a limit, a question gone or already there), nothing is written to any of the others and
   the question is asked again with that child listed and why. The first child's own edit stands: it was its own click
   before the question was asked.
6. **Recently given.** A child given the added question within `exposure.days` (21, `core/settings.py:197`) stays
   ticked, with the days said beside the name: the same rule as one copy today (offered with its days, may be chosen).
7. **Approval.** A changed copy that was approved goes back to waiting (`_edit` already withdraws it,
   `edit_paper.py:147`). The question says how many before the click; the answer names which after. One change to
   several copies is not one approval of several: each copy is approved by itself as today. PROJECT.md §1 "Will NOT
   do" lists approve-all; nothing here adds it.
8. **A slow answer is not "nothing changed".** `engineSend` gives up after `ENGINE_WAIT_MS` (30 s,
   `apps/web/lib/engine.ts:63`) though the engine may still finish and commit. On a timeout the screen says the copies
   may still be made and reads the state again; it never says nothing changed.
9. **How "one paper for all" is recognised, with no schema change.** `maker.make` drops `way` (`same`, `each`, `own`;
   `maker.py:29`), so no row says it. Copies are one paper for all when, each walked back through `replaced_by` to its
   first copy, those first copies held the same questions in the same order, with the same kind, class and week; one
   copy a child, the newest that is not void. Children drawn their own (`each`, `own`) are kept apart by the draw
   (`taken`, `maker.py:90-102`). Its limit: `_draw` takes another child's questions last when a level is nearly empty,
   so two such papers could hold the very same list in the same order and be asked about. It only asks; nothing
   changes by itself. No question is asked for a copy with no such others.
10. **An edited class copy keeps its assessment (the trap in item 6).** The website names a class practice or
    assessment by `setKeySql` (`apps/web/lib/queries-papers.ts:105`): `'areas:'` plus the copy's `key.areas`, and
    `_edit` writes new areas from the questions left (`covers`, `edit_paper.py:158`; stored at
    `focus_paper.py:356`). So on a class copy, an edit that empties a skill and level, adds a new one, or joins two
    lines alike would move that copy to a DIFFERENT assessment, and its page would answer 404 after the click. Rule:
    for `practice` and `assessment`, the new copy keeps the `key.areas` of the copy it replaces; the wording printed
    on the page still comes from what it now holds. Home assessments are safe (their set key is null).
11. **Edit on class kinds (item 6).** Same Edit action on class practice and class assessment copies as on home
    assessments, only on a copy waiting for approval (where a home assessment's row shows it today; an approved
    or printed copy's row keeps today's cell) that was drawn for that child (template `source = 'focus'` and a child; the engine
    already refuses others, `edit_paper.py:137`). Others keep "Change the level before print" or their reason. The
    approve button names the kind ("Approve this class practice / class assessment / home assessment"), not always
    "home assessment" as today (`[roll]/edit-paper.tsx:86`).
12. **Permission by kind.** `changeThisPaper` and `approveThisPaper` ask `home_papers` for every kind
    (`[roll]/actions.ts:54,70`). From now: `class_papers` for practice and assessment, `home_papers` for focus and
    custom, chosen from the copy's own `sheet_instance.kind` read in the database, never from the form; then `mustSee`
    for every code named (the first and each ticked). `approveThisPack` and `changeLevel` already choose this way
    (`[key]/actions.ts:32,53`). **Nobody's access widens:** `mayUse` lets every member of staff take every decision
    today (`apps/web/lib/decides.ts:52`), and `mustSee` still limits a person to the papers of classes they see.

## Assumptions (unattended; for Nimish to confirm)
- The reasons "printed", "given out", "answers uploaded" are the words `printed_why` already gives (`edit_paper.py:47`:
  print opened, given, a capture exists); no new rule decides them.
- The question is asked after a remove of several or an add, not after an approve.
- Two "one paper for all" batches of the same class, kind and week with the same draw are treated as one paper.

## No schema change
None needed: the group is read from `replaced_by` and the template's questions, the change from the history row, and
"follows" is a field in the history row's JSON. If T2's builder finds otherwise, stop and say so (do not add a column).

## Alternatives turned down
- **A `way` column on `sheet_instance`** set by `maker.make`: exact, but a migration, and wrong for every copy made
  before it. Revisit if the recognition rule above ever groups copies an educator did not make together.
- **The browser sends the change for each copy:** a stale or forged list would change papers the educator never saw.
- **Best effort (change those that can, skip the rest):** leaves a class holding two papers again with no one told;
  the cause of the 1 Dec mess.
- **Apply silently to all, no question:** an educator who meant one child (a child's own need) could not say so.
- **Approve all changed copies with one click:** "approve-all" is out of scope (PROJECT.md §1).
- **Keep the single Remove beside the bar:** two ways to do one thing; its second confirm step is what the bar replaces.

## Consequences (bad news first)
- **Race with print:** a copy printed, given or uploaded between the question and the click makes the whole apply
  refuse; the question is asked again without it. Row locks (`_paper(lock=True)`, `edit_paper.py:40`) stop a half
  change, not the refusal.
- **Race with another educator's edit:** a ticked copy edited meanwhile is "edited since"; same refusal, asked again.
  Two applies at once lock in id order, so the second waits and then sees the first's copies as replaced.
- A refused or rolled-back apply may leave rendered PDF files that no row names (rendering happens before commit).
  Harmless; never printed, as nothing points to them.
- About 25 copies render in one request; at 30 s the website may time out while the engine finishes (decision 8).
- A class copy's stored `key.areas` may name a skill and level it no longer holds; its printed words do not.
- **Separate defect, not fixed by this change (ticket T7):** `pack.approve` (a whole class pack,
  `w2_print/pack.py:25`) marks papers printed without recording their questions as given (`shelf.seen_by`); only
  `edit_paper.approve` does (`edit_paper.py:224`). A class copy approved with its pack is later offered the same
  questions as new.
- Order and release: all tickets wait for #967 (it changes `edit_paper.py`) and for approval of S21 and S22.
  Engine changes need an engine redeploy; no migration.

## After the reviews of 1 Dec 2026
- **One person at a time** (`w2_print/hold.py`). Changing and approving lock the children, then the copies, from the
  check to the commit. Printing and giving lock the copies and read them again: a copy replaced meanwhile is refused,
  naming the newer one, and a copy not approved is not printed. Whoever waits gives up after 15 s; a wait given up or a
  deadlock is 409 in words, never 500, and kept nothing.
- **The lock is a name, not the copy's row.** Reading a file of scans is one long transaction that updates the row of
  every copy it meets. Two reviews showed that a lock on that row can end the whole reading, so printing and giving take
  an advisory lock on the code, which a reading never touches. An edit also takes the rows it replaces, without waiting:
  a copy whose scan is being read is refused at once, naming the child. Approving a pack is refused at once for the same
  reason; approving one copy waits, as before.
- **A stopped kind** never brings back a copy an edit replaced while it waited, nor says it did. It takes no part in the
  order above, as before: two people at the same moment can still meet there, and one is told to try again.
- **Every pack fetched from the pack's page, `engine week pack` or `engine week focus --make`** records the print, as
  `/papers/pack.pdf` did. A print from the browser's own menu, `handout` and `/week/render` record none, as before.
- **Asked twice:** a named copy that already took this change is answered as made, not refused (decision 8).
- **A child who moved or left** keeps their copy as it is, with why; a changed copy keeps its own class.
- **Given stays given:** a question an approval recorded is not taken back when the approval is. A child is at worst
  not offered a question they did not see for `exposure.days`. Deleting those rows was built and rejected: a copy can
  leave the screen unrecorded, and the child would then be offered what they had already answered.
- **A pack is one class's:** a generated paper belongs to the class it names, or its child's.
