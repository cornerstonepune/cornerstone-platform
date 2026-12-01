# 0132 — A reader's record is its own, and a notebook's hold can be earned off (amends ADR 0032 §2 and §3)

Date: 2026-12-01
Goal: none — proved by `packages/engine/tests/test_notebook_per_reader.py`, its hidden tests (every PR) and `apps/web/tests/u132-system-read-shows-what-it-saw.spec.ts`.
Status: accepted (Nimish, 2026-12-01, over a Grade 1 child's paper: "the system has identified the right numbers and text
and it's the right answer also. So ideally, it should have already marked those questions as right … Check and correct.")

## Context

On that paper the box reader read 11 of 12 answers right. 10 of them, at 93 to 100 confidence, were held (one since typed by
a person, 9 waiting); the other right one was under the floor and the twelfth was misread, so both wait rightly. The hold: "this child's
equal_groups answers were read wrong 2 times in 7". Both wrong readings, and all seven, were the OTHER reader's: Amazon
Textract by region, on an older paper, four days before. ADR 0035 already keeps a child's confidence floor apart for the
two readers (`floor`, `box_floor`); the count that routes a kind to a person did not.

Measured on live, 1 Dec, read-only:

| | |
|---|---|
| child and kind pairs held by the mixed record | 23, of 14 children |
| held by the box reader's own record | 5, of 5 children |
| box readings held this way that a person has since checked | 35, every one read right |
| of those, readings equal to the key | 21, none overturned |
| answers waiting under this hold | 13: 9 on that paper, 4 of another child whose box record does hold them |

Two more faults in the same rule:

- **A hold could never be earned off.** A held reading carries a reason, so `profiles.build` counted it as one the reader
  gave up on. The 35 right readings above are in no child's record: once a kind was held for a child, it was held for good.
- **A hold let go never reached an answer already read.** `again.remark` starts from the reading as stored, and the
  notebook's hold had emptied it, so it stayed unreadable whatever the notebook now said.

And the Check table showed "nothing" for every one of these (86 answers waiting on live): the reading stored is the empty
text, and the table falls back to the reader's guess only when there is no reading at all.

## Decision

1. **A kind is routed on the reader's own record.** What the region reader got wrong holds only a region reading; what the
   box reader got wrong holds only a box reading. The limits (`MIN_STOOD`, `read.route_above_overturn`) are unchanged.
2. **A reading the notebook held counts as the reading it was.** A reason that starts "this child's" is the notebook's, not
   the reader's doubt: what the reader read is in `guess`, and a person's check of it is a check of the reader.
3. **Marking again asks the notebook again.** `again.remark` puts a notebook-held answer no person has touched through the
   child's notebook as it stands. Let go, it is marked as any other reading: a right answer settles where its kind is
   trusted (ADR 0032 §5) and is not spot-checked; a wrong one waits (ADR 0029). Where the second reader disagreed
   (ADR 0091), or its confidence is under this child's floor for that reader as the floor stands today, it stays held:
   the floor is asked when a page is read, so letting go must ask it again. It only ever lets go: a reading that stands is never newly held by it.
4. **The Check table shows what the reader saw**: its reading, else its guess; "nothing" only where it saw nothing.

## Rejected

- **Settling any reading equal to the key, held or not.** The record supports it (0 of 314 box readings equal to the key
  that the box reader stood behind or the notebook held were overturned), but it undoes ADR 0032 §5 (trust earned per kind)
  for 97 more answers. That is Nimish's decision, asked apart.
- **Splitting `kind_trust` by reader.** The same decision, and a migration.
- **Splitting digit confusions by reader.** One answer waits under that hold on live, and the one checked was misread.

## What puts it right on live

Merging marks nothing by itself: the deploy runs `legacy mark-again` (answers a person typed), not `remark`. The 9 answers
settle at the next check anyone makes (`POST /capture/correct` or `/capture/trusted` runs `again.trusted`), while their kind is
trusted (`equal_groups`, 48 of 50 on 1 Dec, the bar is 48). None of the 9 is in the spot-check sample.
