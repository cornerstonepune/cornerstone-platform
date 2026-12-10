# phone-cell-fit

- Live sweep 10 Dec night (390): 7 pages had phone card values past their cell (families, library, catalogue, upload, parent notes, skills, studio start). Cause: a page's own no-wrap line or picker deeper than the cell's first child.
- Kit: everything inside a card's value cell shrinks to the cell (min-width 0, max-width 100%), wraps (white-space normal except .num, time, grade chips), and its boxes wrap.
- Checked on live by injecting the rules into a 390 px frame: cut cards 64 -> 1.
