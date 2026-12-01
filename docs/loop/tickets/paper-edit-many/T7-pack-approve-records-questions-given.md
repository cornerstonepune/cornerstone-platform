# T7 — Engine: approving a whole class pack records each child's questions as given

_A separate defect found while planning paper edit (ADR 0131, Consequences). Not part of items 3, 4, 6; no screen.
Body ready to paste after #967 merges (the job asks every ticket to wait for it; this one shares no file with it)._

## Goal
When a class pack is approved (`pack.approve`), each named child's paper's questions are recorded as given
(`shelf.seen_by`), exactly as approving one copy does, so those questions are not offered to that child again as new
inside `exposure.days`.

## The defect (main f729d3f13)
- `edit_paper.approve` records them: `shelf.seen_by(conn, p["tenant_id"], p["child_id"], p["week"], p["item_ids"])`
  (`w2_print/edit_paper.py:224`).
- `pack.approve` (`w2_print/pack.py:25`) sets `print_status = 'printed'` and the approver on every `'new'` sheet in
  the pack and records nothing. A class copy made to wait (an edit, or `maker.make(approve=False)`) and approved with
  its pack is later offered the same questions as new.

## Files to change
- packages/engine/engine/w2_print/pack.py — `approve` returns each approved row's tenant, child, week and template
  questions, and calls `shelf.seen_by` for each row with a child
(only this; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- none needed beyond the failing tests; the change is inside `approve`.

## Pattern to copy
- `edit_paper.approve` lines 218–224: the update, then `if p["child_id"]: shelf.seen_by(...)`.

## Data
- sheet_instance (print_status, approved_by, child_id, week, sheet_template_id, tenant_id), sheet_template.item_ids,
  item_exposure (written only through `shelf.seen_by`).

## Done when
- [ ] `cd packages/engine && uv run pytest -q -p no:cacheprovider tests/test_pack_records_given.py tests/test_pack.py`
      passes
- [ ] lint and typecheck pass (hidden: `tests/holdout/test_pack_records_given_hidden.py`)

Visible cases:
- a pack of three named papers waiting → approve → `item_exposure` holds each child's own questions for that week.
- the next draw for one of those children (`focus_paper.plan`) does not offer those questions inside `exposure.days`.

Hidden cases:
- spares (no child) record nothing; the return counts (`sheets`, `named`, `spares`) unchanged.
- sheets already printed before the click are not approved again and record nothing new (no duplicate rows).
- **access:** approving section A's pack never records anything for a child of section B, even one with a paper the
  same week and kind.
- a refused approve (no `by`) writes nothing.
- `checks/scenarios_week.py` still passes as before.

## Don't
- don't touch: `edit_paper.py`, `shelf.py`, `maker.py`, apps/web
- don't write `item_exposure` directly; only through `shelf.seen_by`
- no new dependencies · no schema changes · no edits to existing tests

## Shares files with
- none of T1–T6. May be built in any order after #967.

## Meta
Budget: files<=1 lines<=40
Screens: none (engine)
Blocked by: #967
