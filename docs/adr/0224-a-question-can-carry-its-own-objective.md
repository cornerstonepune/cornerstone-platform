# ADR 0224: a question can carry its own objective

Date: 2026-12-13 · Status: accepted (Nimish 13 Dec 06:49 UTC: "fix that part first and tell me the updated nos"; 06:54 UTC
he chose "Yes, build it and apply on live" on the dry run)

Goal: none — a correction to the evidence the maths web is judged on; proved by `packages/engine/tests/test_retag.py` and, on live, by `retag_dry` showing what `retag_apply` writes.

## Context
An answer reached an objective only through its question's kind (`question_objective`, ADR 0195 item 3). On live 13 Dec,
2,636 confirmed maths answers came from 40 kinds and landed on 23 objectives, 11 of the 85 in place value and add/subtract
G1-G4. Some kinds were wrong as a whole: 175 written 2-digit sums under "adds in their head by bridging", 46 written
3-digit subtractions under "finds the missing number", old-paper "write 236 in expanded form" and "compare 456 and 465"
under an estimating skill. A question's own numbers and words say what it tests.

## Decision
- New table `item_objective_tag`: one question to one objective, with the rule that read it, the run that made it
  (not-null key to `flow_run`), and the signer. It is live only when signed (CHECK). It is retired, never deleted.
- The readers `item_objective`, `evidence_objective` and `graph_level_window` (objective arm) take a question's live tag
  first and its kind's live link second.
- `engine curriculum retag [--apply --by <signer>] [--revert <run>]` reads every answered question of config
  `curriculum.item_tags`' subject. The rules are code (the sum's operation, digits and layout; a word problem's size;
  the old paper's words). The objective for each case is config. It writes a row only where the objective changes.
  `--apply` needs the subject's named signer. Runs: `retag_dry`, `retag_apply` (no spend).

## Consequences
- Dry run 13 Dec: 259 questions (838 answers) move; strand objectives with answers 11 -> 23 of 85.
- The kind link stays the default for every question no rule reads, and for new questions until retag runs again.
