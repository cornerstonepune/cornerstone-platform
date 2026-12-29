# 0306 — The finer look: Uptimo's own type, hairlines and glass

Date: 29 Dec 2026. Status: accepted (Nimish). Changes ADR 0153 (Geist for numbers) and ADR 0213 (larger type, boxed cells, a colour for each typed button).

Goal: none — the look of every page; `tests/u160-one-design-system.spec.ts` and `test_design_scale.py` hold it.

## Why

Nimish, 29 Dec 2026, on the live console: "I still feel like the font and all is too big somehow. It does not look as clean ... that modern
feeling, that glass like look ... that fineness is still missing from the UI. It still looks a little childish as a UI." And: "I really like how
our Optimo tool has come out ... The entire design language there, except for the fact that the numbers sort of just move ... those parts can be
skipped, but apart from that, the entire design language of the tool is quite nice." He was shown the drawing next to today's console and
answered "mostly approved" and "yes go ahead".

The kit had drifted from Uptimo since 10 Dec: 15 px body and 26 px titles, table cells boxed on four sides, buttons with a coloured tile for
each kind of action, 44 px controls on a desk, a second face for numbers.

## Decided

1. **One face, four sizes.** Inter for words and numbers (tabular figures). 12 labels and captions, 13 secondary, 14 body, tables and
   section titles, 20 the page title and a figure. Weights 400, 500, 600.
2. **A table is one white card with hairlines** between its rows and columns, a pale 12 px head, nothing raised and no edge round a cell. A name
   that opens something is ink over a faint underline, blue under the pointer.
3. **A desk has desk-sized controls.** With a mouse on a screen 768 px or wider a control is 36 px and a row's button 30 px. A thumb keeps 44 px.
4. **One colour for the main action** (navy). Every other button is white with a hairline and its icon; the kind of action is said by its icon
   and word, not by a coloured tile.
5. **Glass only on what floats:** the top bar (it now stays in view, 60 px), menus, and the page behind an open window (dimmed and blurred). Never
   a card that holds data. Someone who asks their computer for less transparency gets solid white.
6. **A class is a faint tint with a dot of its stage's colour**, its name in ink.
7. **A figure is a small card**, its label over its number. One figure alone is a fact in the line, not a card.
8. **Numbers do not move.** Uptimo's counting figures are left out (his words above).

## What holds it

`docs/frontend/tokens.json` holds every value; `tests/m1-09-tokens.spec.ts`, `tests/u160-one-design-system.spec.ts`, `test_ux_rules.py` and
`test_design_scale.py` hold the scale, the bar and the card; `tests/tokens-file.ts` `leastTap` holds the least size of a control at each width;
`docs/ux/probe.js` measures a page. Tests that pinned the earlier values (13/15/17/26 px, Geist, a 72 px bar, 44 px controls on a desk) now pin these.
