# 0133 — A box reading that equals the right answer is marked right without a person (amends ADR 0032 §5)

Date: 2026-12-01
Goal: none — proved by `packages/engine/tests/test_box_right_settles.py` and its hidden tests (every PR).
Status: accepted (Nimish, 2026-12-01. Asked: "should a box reading that equals the right answer be marked right without a
person?" Answered: "Yes, mark them right". The recommendation put to him was to wait for ADR 0132's fix and its count on
live; ADR 0132 therefore merges first.)

## Context

ADR 0032 §5 lets the reader settle a right answer alone only on a kind of question it has earned trust on: 95% of its last
50 readings of that kind, right and wrong answers together, as a person read them. The box reader's misreadings turn a right answer into
a wrong one; none has been seen to turn a wrong answer into the right one. A wrong reading waits for a person whatever the kind
(ADR 0029), so trust in a kind says little about a reading that equals the key.

Measured on live, 1 Dec, read-only: box readings the reader stood behind or the notebook held, that a person has checked.

| kind | equal to the key, checked | of those, not what the child wrote | waiting now only for trust |
|---|---|---|---|
| bare_sum | 104 | 0 | 36 |
| card | 12 | 0 | 29 |
| grid_method | 41 | 0 | 15 |
| expanded_columns | 0 | 0 | 11 |
| lattice | 2 | 0 | 5 |
| missing_number | 0 | 0 | 1 |
| equal_groups, column_grid, word_2step | 161 | 0 | 0 |
| **all** | **320** | **0** | **97** |

Weak spots, told to Nimish: 12 of the 97 are of two kinds no person has ever checked, and 5 of one checked twice. A person
checking sees the reading first, which can hide a misread. None of the 97 is under its child's confidence floor of today.

## Decision

1. **A right answer read in boxes settles whatever its kind's standing.** "Read in boxes" is a reading with `boxes` in it.
   "Right" here is the key itself, one number (a thousands comma aside): an estimate inside its tolerance but not its key,
   and a list, are still held until their kind is trusted. He was asked about a reading that equals the right answer; a
   misread has many values near one to land on, and no estimate and no list read in boxes has been checked.
2. **Everything else that makes a person look stays**: the confidence floor and every doubt of the reader, the notebook's
   holds (ADR 0132), a second reader that disagrees (ADR 0091), every wrong and every blank (ADR 0029), and the spot-check
   (`marking.spot_check_rate`, 15%), which now draws from every kind: it is what would show this decision wrong.
3. **A region reading still needs its kind trusted.**
   The floor is asked when a page is read and when a notebook's hold is let go (ADR 0132); a reading already standing is not
   asked again if the school later raises `read.auto_confirm_above` (0.90 today), as for any reading of a trusted kind.
4. **Answers already waiting are marked again** by `again.trusted` at the next check or sign-off anyone makes: it covers every
   box reading, and the trusted kinds' other readings as before. No one's check is written over, nor one made while it runs:
   an answer somebody is saving at that moment is left for the next check, and each write asks again that the answer is
   unsigned and no person has read it.
5. **`kind_trust` itself is unchanged**, and so are the kinds' stages. Right box answers that settle alone leave its window, as a trusted
   kind's do, so a kind read mostly in boxes earns trust more slowly; only its region readings need it.
   They leave the child's notebook too, so its floor for the box reader is measured on what is left. Measured on live (the 415
   box readings checked, the right ones that would settle alone taken out): of 25 children, 2 rise from 70 to 95, 1 falls
   from 95 to 70, 22 stay. 13 of the 320 right readings are between 90 and 95. It errs towards a person looking.

## Rejected

- **A least number of checks per kind first.** It would hold 17 of the 97. Nimish's answer named no exception; the spot-check covers those kinds.
- **Splitting `kind_trust` by reader.** A migration, and it would not touch the answers asked about.
