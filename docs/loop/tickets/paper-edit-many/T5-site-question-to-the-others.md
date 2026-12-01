# T5 — Site, S22: "Apply the same change to the others?"

_Body ready to paste after Nimish approves S22-check-answers and T2, T4, T6 merge. ADR 0131 decisions 2–8; S22 states 6–14, 17, 18._

## Goal
After a remove of several or an add on one copy of one paper for all, the page asks "Apply the same change to the
others?" with a table of the other children: those who can take it ticked and free to untick, those who cannot
listed off with the reason; one click applies it to the ticked ones, all or none.

## Files to change
- apps/web/app/(app)/children/assessments/[key]/[roll]/edit-paper.tsx — the question (DataTable + bar), shown when
  the page comes back from an edit (`done` = remove or add) and the engine's `others` lists any copy
- apps/web/app/(app)/children/assessments/[key]/[roll]/actions.ts — `applyToOthers(f)`
(only these; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- `export async function applyToOthers(f: FormData): Promise<void>` throwing "not implemented". Form fields: `qr`
  (the new code the first edit made), `qrs` (ticked codes), `key`, `roll`. Nothing about the change is sent.

## Pattern to copy
- `changeThisPaper`: `QR` check on `qr` and every `qrs`; permission by kind as T6 made it (read each copy's kind in
  the database); `mustSee(me, "papers", [{ qr }, ...qrs.map((q) => ({ qr: q }))])` before `engineSend`.
- `approveThisPack`'s `EngineDown` catch for "not answering".

## Data
- engine `GET /paper/{qr}/others` and `POST /paper/{qr}/others` (T2). No query of its own.

## Done when (visible cases in `apps/web/tests/u131-paper-apply-to-others.spec.ts`)
- [ ] five other children, three can, one printed, one no longer holds the question removed: takeaway line above the
      table "3 of 5 can take this change"; the two who cannot first (worst first), unticked, disabled, each with
      its reason as a StatusChip; the three ticked (state 6).
- [ ] the bar says before the click how many approved copies will wait for approval again (state 6).
- [ ] apply → each child's new code, and which now wait for approval again; no approve-all button (state 11).
- [ ] every other copy unable: the table, nothing to tick, button off, "Not now" only (state 7).
- [ ] only one copy, or each child's own paper: no question at all (state 8).
- [ ] unticked down to none: button off, "Tick at least one, or choose Not now." (state 9).
- [ ] recently given: still ticked, days said beside the name (state 10).
- [ ] "Not now" changes nobody; the page shows the first copy only.
- [ ] `cd apps/web && npx playwright test tests/u131-paper-apply-to-others.spec.ts` passes; lint, typecheck, tokens only.

Hidden cases (`apps/web/tests/holdout/u131-paper-apply-to-others-hidden.spec.ts`):
- all or none (state 12): one ticked copy printed meanwhile → no other child changed; the question asked again
  with that child listed off and why; the first child's own edit still stands.
- slow (state 13): after `ENGINE_WAIT_MS` the page says the copies may still be made and reads again; never
  "nothing changed". Not answering (state 14): says so, nothing claimed.
- phone 390: table above the bar, no sideways scroll, rows and buttons 44 tall; keyboard: first enabled checkbox →
  … → Apply → Not now; after Apply focus lands on the result line (state 18).
- **access:** one ticked code belongs to a class the person does not see → `/refused?...&paper=1`, engine never
  called, NO copy changed (not even the ones they do see).
- a forged `qrs` value (not a code) → back to the paper, nothing sent.

## Don't
- don't send `removed`/`added`/`at` from the browser; don't decide who can on the site (the engine's `can`/`why`)
- no "approve all"; no best-effort apply; never "nothing changed" on a timeout
- don't touch: copy-columns.tsx, the remove bar (T4), the approve button wording (T6)
- no new dependencies · no schema changes · no edits to tests

## Shares files with
- `edit-paper.tsx`, `[roll]/actions.ts`: T4, T6. Build last of the site tickets.

## Meta
Budget: files<=2 lines<=200
Screens: S22-check-answers
Blocked by: #967; T2; T4; T6; Nimish's approval of S22-check-answers
