# Handoff: UX batch B3 (children + attendance), 10 Dec 2026

- Kit PR 1421 merged: .data-table frame, tick column counted in table width, phone card actions + 24 px ticks, folded rail names, Column.tip.
- Specs PR 1442 merged (u6, u7, u11, u70, u72, u74, u87, u182 updated for the new layouts).
- Pages PR 1434 (claude/project-thread-zidae2): /children one table (class folds, ticks -> one paper), class picture as a table,
  /growth/[id] one page with tabs, attendance register in place + taken/not-taken folds + ticks, reports one table by stage.
  Needs help amber, never red (lib/state-scale.ts).
- Attendance overview (Nimish, 10 Dec live review): numbers, % and month heads never wrap; reasons are filter tags with counts over ONE
  full-width children table (every attendance column, reasons as one-line chips); the weekday box is one line under Classes.
- Next (local branch b3-child, two commits): child page as a flow (Home assessment header action at ?tab=home, Learning tab = sentence,
  count strip, one topic table with the topic opened beside it; To check tab; parent report state on its tab). Its spec changes
  (u2, s11, p4, u20, u36) need a plan/ branch and Nimish's OK.
