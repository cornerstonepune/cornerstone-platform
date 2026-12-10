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

## Live check 10 Dec 15:20 UTC (main with PR 1461)
- /children: class summary table, 1.2 screens (was 10.3), fits. Attendance overview: one Classes table, 1.5 screens, fits.
- Fixed here: attendance "Everyone to watch" table ran 32 px past the screen (Why words on one line): Why words may now wrap.
  Child page Learning: topic table ran 12 px past its column and the open-topic panel stretched the page to 4.2 screens:
  Skills column takes the rest, Last paper 12.5rem, State 10.5rem, panel 22rem and scrolls inside itself.
- Left: the child tab row scrolls sideways at 1440 when a tab says its state ("out of date" on Parent report).

## Live check 10 Dec 16:05 UTC (after PR 1485) and fixes
- Child tab row ran 202 px past the screen: tabs tighter (gap 0, padding space-2), "The words" tip moved beside the count strip on Learning.
- /across: last two headers (pinned by u96) ran past the screen: number columns as wide as their headers. Title stays "Across every class"
  (u96 pins it; Nimish locked the page 22 Oct); its trail already reads Children › Across every class.
- /attendance Today: Classes table full width (wide); the empty "Away, and no parent has told us" box shows only when a child is in it.
- Everyone to watch stays one of the reason tags (u190 pins it); each reason tag filters the one table.

## Live sweep 10 Dec 23:20 IST (sweep thread) and fixes
- Children "1 notes": the strip's words take the singular.
- Reports (10.8 screens): with several classes and nothing chosen, one row a class (GradeChip -> ?class=); a class shows its children.
- Across tall rows: a subject and its stage chips on one line.
- Attendance overview 58 links: month cells are plain figures.
- u190 #7 reads the "Away, and no parent has told us" region on a day with none: the region stays, as one quiet line.
- Known: u24 "a child's page shows their newest papers" expects Their papers on the child page's first tab; since PR 1454 it is the
  Papers tab (?tab=papers). Needs a plan-branch test change (Nimish's OK). u74 #1 fails on main too (row order), not this PR's.

## Live re-measure 10 Dec 21:00 UTC (sweep thread) and fixes
- Attendance overview P3 "64 cells wrap": the month figure sat in a padded inline-block (read as two lines). Now bare text, the
  colour on the cell's tone; PctBlock and .b-pct-block removed (no other user).
- Children P12 "1 notes": the probe read "...two weeks 1" + "notes to confirm" across tiles; the tile now says "parent notes to confirm".
- Reports at 390 scrolled sideways: summary tiles with long lines (u74 pins the consent words). Kit: on a phone a tile line wraps
  inside its tile (blocks.css .b-stat), the figure never.
- /across P7 (menu "Children" vs h1 "Across every class"): kept; u96 pins the title, Nimish locked the page 22 Oct, coordinator agreed.
