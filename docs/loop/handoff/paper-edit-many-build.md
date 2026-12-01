# Handoff: editing a paper before print, built (T1 to T7)
**Built directly, in one branch, at the owner's word (1 Dec 2026); reviewed four times before merge.**
- What: remove several questions at once, the same change offered to the other copies, Edit on class practice and class
  assessments, a pack's approval records the questions given, one person at a time on a copy (`w2_print/hold.py`).
- Why each rule: ADR 0131 and its last section (the reviews of 1 Dec). Screens S21 and S22 as approved. No migration.
- `u76-edit-a-paper.spec.ts` is changed: it pressed the one-at-a-time Remove that S22 takes away. Same steps, new control.
- Order: the engine before the site. Open tabs need a reload. Vercel's `live database` check holds the site until then.
- Not done: measuring on live.
