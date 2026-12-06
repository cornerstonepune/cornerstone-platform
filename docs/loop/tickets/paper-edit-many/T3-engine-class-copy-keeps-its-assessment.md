# T3 — Engine: an edited class copy stays inside its class practice or assessment

_Body ready to paste after Nimish approves S21-assessment, and #967 and T1 merge. ADR 0131 decision 10 (the trap in item 6)._

## Goal
When a class practice or class assessment copy is edited, the new copy keeps the `key.areas` of the copy it replaces,
so the website still files it under the same assessment; the printed words still come from what it now holds.

## Why (the trap)
The website names a class practice or assessment by `setKeySql` (`apps/web/lib/queries-papers.ts:105`):
`'areas:'` plus the copy's `key.areas`. `_edit` makes the new copy with `{"areas": covers(qs)}`
(`edit_paper.py:158`), stored as `key.areas` by `focus_paper.print_paper` (line 356). An edit that empties a skill
and level, adds a new one, or joins two lines alike changes `key.areas`, so the copy moves to a DIFFERENT
assessment and its page answers 404 after the click. Home assessments (`focus`, `custom`) have no set key: unaffected.

## Files to change
- packages/engine/engine/w2_print/edit_paper.py — in `_edit`, after `print_paper`, for `p["kind"] in ("practice",
  "assessment")` write the replaced copy's `key -> 'areas'` onto the new copy (`jsonb_set`), in the same transaction
(only this; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- `def _keep_set(conn, p: dict, new_qr: str) -> None` raising `NotImplementedError`, called from `_edit`.

## Pattern to copy
- The `update sheet_instance ... where id = %s` statement right below `print_paper` in `_edit`.

## Data
- sheet_instance.key (jsonb: `how`, `areas` = [{name, level}]), sheet_instance.kind.

## Done when
- [ ] `cd packages/engine && uv run pytest -q -p no:cacheprovider tests/test_edit_class_copy.py` passes
- [ ] lint and typecheck pass (hidden: `tests/holdout/test_edit_class_copy_hidden.py`)

Visible cases (a class practice made by `maker.make`, way `same`, so `source = 'focus'` with a child):
- remove every question of one skill and level → the new copy's `key.areas` equals the old copy's.
- the new copy's other key fields (`how`, the render's own) are the ones `print_paper` wrote.

Hidden cases:
- add a question of a skill and level the copy did not cover → `key.areas` unchanged.
- a class assessment, same as practice.
- a home assessment (`kind = 'focus'`) edited → `key.areas` follows what it holds, as today.
- after two edits in a row, the newest still carries the FIRST copy's areas.
- **access:** an edit refused (printed copy, or a code of another school) → no copy's key changes.

## Don't
- don't touch: `focus_paper.py` (the printed words must keep coming from what the copy holds), apps/web,
  `setKeySql` (the identity rule lives in the data, not in a second reading on the site)
- no new dependencies · no schema changes · no edits to existing tests

## Shares files with
- `edit_paper.py`: #967, T1, T2. Build after T1, before T2 (T2's copies rely on it).

## Meta
Budget: files<=1 lines<=40
Screens: S21-assessment (the copy stays in its list; no UI change in this ticket)
Blocked by: #967; T1; Nimish's approval of S21-assessment
