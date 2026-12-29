# Children: the classes first, then a class, then the child (ADR 0320, thread "Make console navigation intuitive and measurable")

- 29 Dec 2026, slice 3 of the arrangement Nimish approved the same day (drawing `design/wireframes/SO-console-rearranged.html`). On top of
  slice 2 (PR 1866), which is on slice 1 (PR 1863).
- `/children` is a card per class; `/children/<class>` is that class's children, one line each, with By skill, By topic and Matrix as tabs.
  The old `/children?cls=`, `?skill=` and `?open=` addresses still land in the right place.
- New: `components/children/class-list.tsx`, `class-about.tsx`; `mayOpen(href)` in `lib/rights.ts`. Gone: the child's side window on the list, "Group by".
- "Not seen for two weeks" became "No note for 2 weeks": absence is Attendance's to say.
- Next: the menu, Money, then profit and loss and the balance sheet.
