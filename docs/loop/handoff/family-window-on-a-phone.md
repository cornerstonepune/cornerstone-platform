# Handoff: the family's window fits a phone (23 Dec 2026)

- Found while taking new pictures for the coordinators' guide: opened from the Families list on a phone, a family's window was 599 wide on a 390 screen, so Remind, Copy sign-in link and Correct ran off the edge. The family's full page was right.
- Cause: the window's body is a grid with no column written, so its one column grew to its widest table. Now `minmax(0, 1fr)` in `components/blocks.css`.
- Measured on a local production build: 34 window and panel addresses of the map at 390; the family's was the only one too wide (598 before, 390 after), the rest did not change.
- No browser test: a test may not measure layout (loop-guard). The walks open the page and not the window; adding windows to `docs/ux/layout-sweep.mjs` is the lasting guard and is not done here.
