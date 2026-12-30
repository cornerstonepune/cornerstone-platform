# 0333 · A paper has one name: what is printed at its top

30 December 2026. Status: accepted (Nimish, 30 Dec 2026, on the page check's list: "do whatever is required"; the choice was left to the build).
Goal: none — proved by apps/web/tests/u334-one-name-for-a-paper.spec.ts.

## Why

The page check found one paper with three names: the page said "Home assessment", the sheet "Paper 2", the record "evaluation". On a child's page every
paper drawn for the child was called "Home assessment", an evaluation too, because the code named a paper by how it was made.

## Decided

1. **The name**, in this order: the name an educator gave it; else the title printed on it; else the skill and level it tests; else the skills it
   was drawn on, two of them said and the rest counted ("2-digit + 1-digit + Tally marks + 3 more").
2. **Its kind is not its name.** Class assessment, Home assessment, Evaluation and Class practice are said beside the name, never in place of it.
3. **Its code** (CS…) is said once, where someone has the sheet in hand. It is never the name.
4. One definition: `paperNameExpr` in `apps/web/lib/papers-cte.ts`. Every page that names a paper reads it.

## What it costs

Two papers on the same skills have the same name. Their week, beside it, tells them apart.
