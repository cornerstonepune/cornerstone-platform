# 0135 — Stopping a kind of question never ends the reading of a scan

Date: 2026-12-01. Status: proposed (takes effect when Nimish merges it). Follows 0131, last section.
Goal: none — proved by `packages/engine/tests/test_stop_held.py` (PR 983).

## Why
`w1_bank/retire.py` `stop` updates the rows of the copies it sends back, in no order, waiting on each. Reading a file of
scans is one long transaction that holds the row of every copy it meets (`legacy.import_scan`). The two can deadlock and
the reading is the one ended. Also: the copies are listed before the wait, so one given meanwhile still loses its
approval; and one whose print was opened goes back to waiting, where `edit_paper.approve` calls it printed and refuses.

## Decision
1. The copies of every level are locked together, before anything is written, by `hold.to_change` (children, then names:
   the one order of 0131). Then their rows are taken (3), and only then are they listed again: listed before, a copy
   whose reading ends between the list and the rows would be sent back although it was read. A copy given, replaced or
   read while this waited is no longer in the list.
2. A copy listed now and not locked (approved while this waited) refuses the stop in words, nothing written. Never silent.
   One approved after that last look is as one approved just after the stop: it stays approved, as approving has always
   allowed. A wait given up is refused in words too.
3. Their rows are taken by `hold.in_use`, never waited for. If any still in the list is in use the stop is refused at once, in the answer's
   own form (`stopped: False`, `why` naming the copies and `hold.IN_USE`), nothing written.
4. A copy whose print was opened (flow `printed`) is not sent back, as a given one is not: it has left the screen, and
   sending it back left it where no one could approve or edit it alone. **For Nimish to confirm:** the goal
   (`goals/gen_retire_a_kind.yaml`) says "approved but not yet given" and was written before prints were recorded.
   The other reading is to send it back and let `edit_paper.approve` clear it.
5. `workflows.json` declares the handover `retire.py` → `hold.py`.

## Turned down
- `nowait` alone in `stop`: the reading is safe, but a given met while waiting is not seen.
- A lock on the copy's row in order: 0131 showed it can still end a reading.

## Consequences
A stop can be refused while a class's scan is being read; it is pressed again after. A paper being made or approved at
the very moment of a stop, not yet kept, is still not seen by it, as before: its own ticket if it matters.
A copy not in the locked list is never written, so the stop waits on no row: `tests/test_stop_held.py`.
Measured under stress, the real reader against two stops at once: 4 readings lost in 170 before, 0 in 474 after.
