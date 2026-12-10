# Handoff: Studio Start phone cards (10 Dec 2026)

- Live 390 re-measure (UX thread, 21:00 UTC): Start 11/12, 10 targets in phone cards under the size (the strand tick boxes, 16 px, no label) and 1 card cut (no-wrap strand text from PR 1492 runs past the card).
- Fix: each tick sits in a label a thumb wide and tall on phones only (max-md, var(--tap)); strand, codes and grade-line text stay on one line from md up only.
- Next: re-probe /setup/curriculum/studio/start on live at 390 and 1440 after deploy.

- 21:50 UTC live: tick targets fixed (0 small); 1 card still cut: the Source cell (tile + "Cambridge Primary Mathematics 0096") was no-wrap on phones too. Now no-wrap from md up only.
- 22:20 UTC live 390: P6, page 4.0 screens (cap 4). Strand and grade-line cells take the whole card line (`line: true`), as the kit does for long text. Simulated on live: 3.8 screens, 12/12.
