# Handoff: UX batch B3 (children + attendance), 10 Dec 2026

- Merged: kit PR 1421, specs PR 1442, pages PR 1434 (children, class, child tabs, attendance overview tags + one table, reports).
- This PR: the child page as a flow (Nimish, 10 Dec, live: "too cluttered... goes on and on"). Header action Home assessment
  (?tab=home); tabs Learning | To check | Next checks | Papers | Attendance | Notes | Grade and class | Maths map | Report card |
  Parent report (its state a word on the tab); Learning = one sentence, one count strip, one topic table with the picked topic
  opened beside it; Repeated mistakes only when there are some. Specs in plan PR 1452 (merge it first).
- Next: separate count columns in the topic table (Needs help | Practising | Secure | Not yet) need u20/u36 changes; a probe check
  that no number, date or header wraps; fold /children/[class]/[roll] into /growth/[id].

## 10 Dec 13:25 UTC: live check
- Merged + deployed: 1434, 1452, 1454 (main e8a2966). Live Classes table: full width, no wrapping.
- Found on live at 1250px: Children to watch ran to 1506px (three reason chips, a tag per weekday). Fix: one tag a reason, reasons as words, narrower columns.
