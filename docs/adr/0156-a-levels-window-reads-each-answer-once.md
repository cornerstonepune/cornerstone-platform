# 0156: a level's window reads each answer once

Date: 2026-12-07
Status: accepted
Goal: none — this records why `graph_level_window()` was rewritten; issue #1102 and u66's budget are the check.
Supersedes nothing. Amends the body of `graph_level_window()` (ADRs 0108/0137 line, last in migration 20270125210000).

## The problem

The levels page (`/setup/curriculum?approve=1&tab=levels`) took 5.1 s in the nightly. Today's "Levels to review"
count reads the same rows. Both read `level_calibration` → `child_level_state` → `graph_level_window()` with no child
given, so every load computes every child's window.

That function found three figures per unit and level with correlated sub-selects over the whole answer set:
the latest day's share, the repeating misconception, and whether a pass was rechecked. Each output row scanned every
answer again, so the work grew with the square of the answers:

| answers | old body | new body |
|---|---|---|
| 3,600 | 5,046 ms | 184 ms |
| 90,000 | did not finish | ~3,200 ms |

(generated answers, one school, this cloud session's Postgres 16; worth re-measuring on live's size.)

## The decision

Keep the function, its columns, its rule and its config rows; rewrite its body as one pass:

- window functions over the answers give the window flag, the latest day, the day's share and, for each answer,
  the right answers after it;
- one grouping per unit and level gives every figure, the repeating misconception joining that grouping as one more
  row (a join between two CTEs is planned at a guessed one row and became a 33 s nested loop at 90,000 answers);
- "rechecked" is a passing window day plus `state.recheck_days` on or before the latest passing day at this level or
  a harder one: the same condition as the old pair search, computed from a minimum and a maximum.

The ticket proposed a kept table rebuilt per child. Not taken now: it adds a table (the budget may only shrink,
CP-27), a rebuild hook on every evidence change, and a second copy of the rule's answer that can drift. The rewrite
removes the square; if a year of answers still makes the page slow, the kept table is the next step and this body is
what it would store.

## How it is checked

- Equal output: the old and new bodies returned identical rows on nine generated answer sets (ties in time, answers
  with no difficulty, answers counted in two units, another window, recheck and clearing count, one child).
- `tests/test_db_plans.py::test_a_levels_window_reads_each_answer_once`: no correlated sub-plan and no nested loop in
  the function's plan reads an intermediate result again per row.
- The existing rule tests (`test_graph_rule`, `test_calibration`, `test_graph`, CP-13 proofs) hold its meaning.
