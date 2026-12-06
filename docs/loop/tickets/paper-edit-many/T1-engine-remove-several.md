# T1 — Engine: remove several questions from a copy in one edit

_Body ready to paste as an issue after Nimish approves S22-check-answers and #967 merges. ADR 0131 decision 1._

## Goal
One edit takes several ticked questions off a copy before print: one new paper code, one history row, refused
whole (nothing written) when it would leave fewer than the fewest questions.

## Files to change
- packages/engine/engine/w2_print/edit_paper.py — `remove` takes a list; `_edit`'s "most" refusal counts the new paper
- packages/engine/engine/api/routes/paper_edit.py — the `remove` body takes `item_ids`
(only these; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- `def remove(conn, qr: str, item_ids: list[str], by: str) -> dict` raising `NotImplementedError`
- `class Remove(BaseModel)`: `by: str`, `item_ids: list[str]` (each `^[0-9a-f-]{36}$`, 1 to 40, no repeats);
  `POST /paper/{qr}/remove` reads it. `item_id` (one) still accepted and read as `[item_id]` until T4 merges, so the
  live site keeps working between the two tickets.

## Pattern to copy
- `edit_paper._edit` (line 142) already takes any `ids` and `removed`: `remove` builds the list left and calls it once.
- Route shape: `add` in the same routes file (`_said` maps LookupError 404, PermissionError 423, ValueError 409).

## Data
- sheet_instance (qr_code, replaced_by, print_status, key), sheet_template.item_ids, the history log (`history.keep`),
  settings `assessment.min_questions`, `assessment.max_questions`.

## Done when
- [ ] `cd packages/engine && uv run pytest -q -p no:cacheprovider tests/test_edit_paper_many.py` passes
- [ ] lint (`.loop.json` lint_command) and typecheck pass
- (hidden tests in `packages/engine/tests/holdout/test_edit_paper_many_hidden.py` also run in CI)

Visible cases (`tests/test_edit_paper_many.py`):
- three ids removed → one new code, the old copy void with `replaced_by` the new one, exactly ONE history row whose
  `removed` lists the three in the paper's order; `n` is the count left.
- `uncovered` names each skill and level left with no question (e.g. "Subtract · Hard").
- leaving fewer than `assessment.min_questions` → ValueError naming the fewest; no new code, no history row.

Hidden cases:
- an id not on the paper among the ticked → LookupError, nothing written (no partial remove).
- the same id twice → refused by the route (422), engine never called.
- a printed copy → PermissionError (423), nothing written; a replaced copy → names the newer code.
- the "most" refusal message counts the paper the edit WOULD make, not the old one (today line 154 prints
  `len(p['item_ids'])`).
- **access:** a code of another school (`_paper` finds none) → LookupError 404, nothing written for any school.
- a one-id list behaves exactly as today's single remove (same history row shape).

## Don't
- don't touch: apps/web (T4), `add`, `approve`, `bank` (967's lines), `focus_paper.py`
- no new dependencies · no schema changes · no edits to existing tests
- never keep one history row per question: one edit, one row (ADR 0131)

## Shares files with
- `edit_paper.py`: #967, T2, T3 · `paper_edit.py`: T2. Build order: 967 → T1 → T3 → T2.

## Meta
Budget: files<=2 lines<=80
Screens: none (engine)
Blocked by: #967 merged; Nimish's approval of S22-check-answers
Milestone: paper edit before print (feedback 1 Dec 2026, items 3, 4, 6)
