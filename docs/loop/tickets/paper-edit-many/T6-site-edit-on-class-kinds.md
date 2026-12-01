# T6 — Site, S21 + S22: Edit on class practice and class assessment copies; permission by kind

_Body ready to paste after Nimish approves S21-assessment and S22-check-answers, and T3 and T4 merge. ADR 0131 decisions 11–12; S21 states 1–9, S22 state 15._

## Goal
Class practice and class assessment copies drawn for a child get the same "Edit this paper" as home assessments;
the paper's actions ask the permission that fits the copy's own kind; the approve button names the kind.

## Files to change
- apps/web/lib/queries-papers.ts — the copy row gains `drawn: boolean` (`t.source = 'focus'`), next to `set_key`
- apps/web/app/(app)/children/assessments/[key]/copy-columns.tsx — line 66: Edit when `p.drawn && p.roll_no` for
  kinds focus, practice, assessment; otherwise "Change the level before print" as today
- apps/web/app/(app)/children/assessments/[key]/[roll]/actions.ts — `decidingFor(qrs)`; used by `changeThisPaper`,
  `removeFromThisPaper`, `approveThisPaper`
- apps/web/app/(app)/children/assessments/[key]/[roll]/edit-paper.tsx — line 86: "Approve this class practice" /
  "Approve this class assessment" / "Approve this home assessment"
(only these; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- `async function decidingFor(qrs: string[]): Promise<Session>` throwing "not implemented". Rule: read every code's
  `sheet_instance.kind` in the database (never the form); `practice`/`assessment` → `deciding("class_papers")`,
  `focus`/`custom` → `deciding("home_papers")`; codes of mixed kinds → back to the list, nothing sent. Callers then
  `mustSee(me, "papers", ...)` every code, as today.

## Pattern to copy
- `approveThisPack` (`[key]/actions.ts:32`): `kind === "focus" ? "home_papers" : "class_papers"`.
- `setKeySql` in queries-papers.ts for how the copy row reads `t` (sheet_template).

## Data
- sheet_instance.kind, sheet_template.source, sheet_instance.child_id. No schema change.

## Done when (visible cases in `apps/web/tests/u131-edit-class-copies.spec.ts`)
- [ ] class practice waiting for approval: drawn copies show "Edit this paper"; a library worksheet copy shows the
      reason instead (S21 state 1). Class assessment the same (state 2). Home assessment unchanged (state 3).
- [ ] an edited class copy (a skill and level emptied) is still listed in the SAME class practice, waiting again,
      and its page opens (no 404) (state 4; needs T3).
- [ ] approved, printed, given out or uploaded copies: no Edit, the cell a home assessment's row shows today
      (state 5); the exact reason is on the copy's own page; no new query for it. No copies: EmptyState (state 6).
- [ ] the approve button reads "Approve this class practice" on a practice copy and "Approve this class
      assessment" on an assessment copy (S22 state 15).
- [ ] `cd apps/web && npx playwright test tests/u131-edit-class-copies.spec.ts tests/u76-edit-a-paper.spec.ts`
      passes; lint, typecheck, tokens only.

Hidden cases (`apps/web/tests/holdout/u131-edit-class-copies-hidden.spec.ts`):
- a form that says `kind=focus` for a class copy changes nothing about which permission is asked (kind from the DB).
- a person refused `class_papers` → `/refused?kind=class_papers` (S21 state 7), engine never called.
- **access:** a person who does not see the copy's class → `/refused?...&paper=1`, the copy unchanged.
- phone 390: Edit and Approve buttons full width, 44 tall; keyboard order as S21 state 9.
- home assessment flow (u76) unchanged: same permission, same words.

## Don't
- don't touch: the engine (T3 holds the identity rule), `setKeySql`'s cases, `approveThisPack`, `changeLevel`
- don't widen anyone's access: `mayUse` stays as it is (`lib/decides.ts:52`)
- no new dependencies · no schema changes · no edits to tests

## Shares files with
- `edit-paper.tsx`, `[roll]/actions.ts`: T4, T5. Build after T4, before T5.

## Meta
Budget: files<=4 lines<=120
Screens: S21-assessment, S22-check-answers
Blocked by: #967; T3; T4; Nimish's approval of S21-assessment and S22-check-answers
