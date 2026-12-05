# Spec: the curriculum chain, first slice (Grade 1 maths)

Built from the agreed one-page (docs/loop/notes/curriculum-system-one-page.md) and ADRs 0124-0128; planning choices in ADR 0129.

## Yes/no goal
`engine curriculum build --grade G1 --subject NUM` on a database with the school's Grade 1 syllabus tab and NCERT's
Foundational outcomes loaded prints a unit report in which every source line is accounted for, every objective has a
source (or says it has none), one topic and a competency line, and switching that unit on as a person is accepted by
gate 0. The command switches nothing on. A made-up subject runs through the same chain with rows only.

## Tickets (order = dependency)
| # | Ticket | Machine | Depends on |
|---|---|---|---|
| 1 | Source loader | code | — |
| 2 | Subject sheet | code + seeded row | 1 |
| 3 | Write station (`objective-write`) | WRITE | 2 |
| 4 | Place station (`place`) | CHOOSE | 2 |
| 5 | Check, publish and the run (`curriculum build`) | code | 3, 4 |
| 6 | Marks follow their question | code + view | 5, and a unit approved |
| 7 | The window (Google Sheet) | code + adapter | 5 |

## Reused, not rebuilt
`frameworks.STATEMENT` (idempotent upsert of a statement), `machines.write` / `machines.choose`, `spend.capped` and
`spend.price`, `lo_write.forecast`'s pricing, `map_ledger.record` (proposals), `curriculum_edit` (the person's door),
`one_table` (the window's row), `settings.config` (the sheet row), `skill_spec` (skills as prompt rows).

## Not in this slice
Edges, teaching cards, activities, questions, the screen (parked by the one-page). Grades 2-4.

## Estimate, one Grade 1 maths run
About ₹2,300 expected, ₹2,900 worst, so the run's default ceiling is ₹3,000. Assumptions: ~160 source lines (123 school
lines, the number of Grade 1 maths objectives September imported, plus ~8 NCERT 2017 Class 1 maths outcomes and ~30
Foundational outcomes); ~1.2 objectives a line (~190); writer Sonnet 5.5 at ~8k tokens in and 400 out = ₹1.8 a call
(`llm.prices`: ₹176 / ₹880 per million); checker Opus 5.5 at ₹2.57 a call (`skill.measured_inr_per_call`); 1.3
attempts a line on average (2 at worst); place two choices an objective, each a call (~5k tokens, ₹1.2) and a check.
Write ≈ ₹910 (₹1,400 worst), place ≈ ₹1,430 (CHOOSE has no retry). `--estimate` prints the code's own figure before any call.
