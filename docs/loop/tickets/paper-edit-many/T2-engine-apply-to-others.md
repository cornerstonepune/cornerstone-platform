# T2 — Engine: apply one copy's change to the other copies of one paper for all

_Body ready to paste after Nimish approves S22-check-answers, #967 merges, and T1 and T3 merge. ADR 0131 decisions 2–9._

## Goal
After an edit on one child's copy of one paper for all, the engine says which other copies can take the same change
(and why not, in plain words), and applies it to the ticked ones all or none, each with its own code and history row.

## Files to change
- packages/engine/engine/w2_print/edit_paper.py — `others`, `apply_to_others`; `_edit` gains `follows=None, pw=None`
- packages/engine/engine/api/routes/paper_edit.py — `GET /paper/{qr}/others`, `POST /paper/{qr}/others`
(only these; nothing else)

## Skeleton already in place (seed `plan/t<N>`)
- `def others(conn, qr: str) -> dict` — `qr` is the NEW code the first edit made. Returns
  `{"change": {"removed": [...], "added": [...], "at": int|None}, "copies": [{"qr", "roll_no", "can": bool,
  "why": str, "given_days": int|None, "approved": bool}]}` in roll order; `copies` empty when there are no others.
- `def apply_to_others(conn, qr: str, qrs: list[str], by: str) -> dict` → `{"made": [{"was", "qr", "roll_no",
  "withdrew_approval"}]}`. Route body `class Others(BaseModel)`: `by: str`, `qrs: list[str]` (1+, no repeats).

## Rules (all from ADR 0131; nothing to decide)
- **The change** is read from the history row `("sheet_instance", <old code>, "edit_paper")` whose after `qr` is
  `qr`; never from the request. No such row → LookupError.
- **The group:** walk each copy back through `replaced_by` to its first copy; others are copies whose first copy has
  the same `sheet_template.item_ids` in the same order, same `kind`, `section`, `week`; per child the newest copy not
  void; never the first child. `each`/`own` copies never match (no shared list).
- **why**, in this order, first that applies: `printed_why` words; "Changed since: use <code>." (not the newest);
  "No longer holds a question removed."; "Already holds the question added."; "Would fall below the fewest (N)." /
  "Would pass the most (N)."; "That question is no longer used." (not in `drawable_item`).
- **given_days:** `_given_days` (line 276) for the added question; it does not untick (`can` stays true).
- **Placement of an added question:** after the question it followed on the first copy; if this copy lacks that
  question, at the same number; past the end, at the end; `at = 1` → first.
- **apply:** lock every named copy `order by id for update` (as `maker.make` line 120), check all, then `_edit` each
  with `follows=<qr>` in its history row and one shared Playwright (`with sync_playwright() as pw`, as
  `maker.make` line 125). Any code not `can`, or not in the group → raise, nothing written for any (one transaction).
  Refusal text lists "roll N: why" per child, as `maker.make` does.

## Pattern to copy
- `maker.make` (lock, one Playwright, refusal text) · `_edit` and `add` in `edit_paper.py` · route `add` + `_said`.

## Data
- sheet_instance (qr_code, replaced_by, print_status, kind, section, week, child_id, approved_by),
  sheet_template.item_ids, the history log, drawable_item, capture, flow_run, settings `assessment.*_questions`.

## Done when
- [ ] `cd packages/engine && uv run pytest -q -p no:cacheprovider tests/test_edit_paper_others.py` passes
- [ ] lint and typecheck pass (hidden: `tests/holdout/test_edit_paper_others_hidden.py`)

Visible cases: five children made `same`; remove 2 on one → `others` lists four, all `can`; apply to three → three
new codes, three history rows each with `follows`, the fourth untouched; an approved copy comes back
`withdrew_approval: true`.
Hidden cases:
- one ticked copy printed after `others` was read → whole apply refused, the two others unchanged (no new code, no
  history row); its roll and "It was given out." / "Its print was opened." in the message.
- a copy edited by another educator meanwhile → "Changed since", all refused.
- `each`-made copies → `copies` empty. A child's own home paper → empty.
- add placement: other copy in a different order; followed question present / absent / list shorter.
- recently given (within `exposure.days`) → `can` true, `given_days` set.
- **access:** a code of another class or not in the group among `qrs` → refused, nothing written to any.
- the first child's copy is never in `copies` and never changed again.

## Don't
- don't touch: apps/web (T5), `pack.py`, `maker.py`, `focus_paper.py`, schema (none needed; if you think one is,
  stop and write it under Blocked)
- never approve a changed copy; never take the change from the request body
- no new dependencies · no edits to existing tests

## Shares files with
- `edit_paper.py`: #967, T1, T3 · `paper_edit.py`: T1. Build after T1 and T3.

## Meta
Budget: files<=2 lines<=200
Screens: none (engine)
Blocked by: #967; T1; T3; Nimish's approval of S22-check-answers
