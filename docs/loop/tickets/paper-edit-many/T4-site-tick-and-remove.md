# T4 — Site, S22: tick several questions and remove them in one go

_Body ready to paste after Nimish approves S22-check-answers and T1 merges. ADR 0131 decision 1; S22 states 1–5, 13, 14, 16–18._

## Goal
On a copy before print the educator ticks questions; one bar says "Remove N questions", how many stay and which skill
and level would be left with no question, before the click; one click makes one new copy. The per-row Remove goes.

## Files to change
- apps/web/app/(app)/children/assessments/[key]/[roll]/edit-paper.tsx — a checkbox per question row, the bar
- apps/web/app/(app)/children/assessments/[key]/[roll]/actions.ts — `removeFromThisPaper(f)` sends `item_ids`
- apps/web/tests/u76-edit-a-paper.spec.ts — changed by the plan seed only (it clicks the old "Remove" link)
(only these; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- `export async function removeFromThisPaper(f: FormData): Promise<void>` throwing "not implemented";
  `changeThisPaper` keeps only the add path.
- u76's remove steps rewritten by the seed to tick and use the bar.

## Pattern to copy
- `changeThisPaper` (`actions.ts`): `deciding`, the `QR`/`ITEM` checks, `mustSee(me, "papers", [{ qr }])`,
  `engineSend`, `backTo` with `done`/`n`/`withdrew`/`gone`. Each id checked with `ITEM`; 1 to 40 ids.
- The bar counts are computed on the page from the review the page already reads (`edit_paper.review`: questions,
  `covers`, limits); the engine still refuses on its own (T1) and its words are shown as they are.

## Data
- none new; the page's existing review read.

## Done when (each line is a visible case in `apps/web/tests/u131-paper-remove-several.spec.ts`)
- [ ] nothing ticked: the bar's button is off and reads "Tick the questions to remove. Nothing is ticked." (state 1).
- [ ] three ticked: "Remove 3 questions", "9 stay of 12", and a warning tag (StatusChip, warning tone) naming each
      skill and level that would be left with no question; worst first (state 2).
- [ ] below the fewest: button off, Notice says the fewest and how many would be left (state 3).
- [ ] after the click: one status line starting "Removed 3 questions:" with how many it now holds and the new code, as drawn; an approved
      copy says it waits for approval again.
- [ ] no per-row Remove link or button anywhere (u76 lines 168–169 still hold).
- [ ] `cd apps/web && npx playwright test tests/u131-paper-remove-several.spec.ts tests/u76-edit-a-paper.spec.ts`
      passes; `npm run lint` and typecheck pass; tokens only (CI rejects raw hex/rgb/[..px]).

Hidden cases (`apps/web/tests/holdout/u131-paper-remove-several-hidden.spec.ts`):
- printed meanwhile (state 4) / replaced meanwhile (state 5): the engine's words shown, ticks kept, nothing claimed.
- engine slow (state 13): "may still be made; read again" with a Read again link; never "nothing changed".
- engine not answering (state 14): says so; the page reads the copy again.
- phone 390: no sideways scroll; checkboxes and the button 44 tall; keyboard order checkbox → bar → button, and focus
  lands on the status line after the click (state 18).
- **access:** a person who does not see this copy's class → `/refused?...&paper=1`, the engine is never called, the
  copy unchanged.
- a forged `item_ids` entry that is not an id → back to the list, nothing sent.

## Don't
- don't touch: copy-columns.tsx, the add form, the approve button (T6), the question to others (T5)
- don't compute the new paper on the site; don't keep a second remove path
- no new dependencies · no schema changes · no edits to tests other than the seed's

## Shares files with
- `edit-paper.tsx`, `[roll]/actions.ts`: T5, T6. Build order: T4 → T6 → T5.

## Meta
Budget: files<=3 lines<=180
Screens: S22-check-answers
Blocked by: #967; T1; Nimish's approval of S22-check-answers
