# Handoff: UX batch B2, assessments pages (ADR 0213)

Thread "Redesign assessments pages", 10 Dec 2026.

## Done
- Kit PR 1419 (trail "Group › Page" on top-level pages, 40 px rows, 44 px back/forward on phones) and PR 1432 (kit Button compact in grid cells, 4 px cell padding, typed actions 44 px on phones): MERGED.
- PR 1433 (plan/ux-b2-assessments): /children/assessments is one table: grade segments, one fold per grade and topic, newest first, a topic past 10 papers folds its older ones apart, typed Next action per row, ticks print copies. Board, lanes, topic view and view toggle deleted (?view=reading kept behind "Files read lately"). /worksheets/taxonomy is "Worksheets by case". /across typed check + follow-up column. One assessment, a child's paper, upload: typed approve/print/check/sign off.
- PR 1435: /library on the kit in place ("Every question"), linked both ways with /setup/question-bank. MERGED.
- Specs moved with the replaced behaviour: u87 -> u213, p61 deleted, ~25 re-pointed; u51 long-table counts each fold; u49 accepts a fold whose "Show them" goes once open; goals/*.yaml name the moved tests.

- PR (plan/ux-b2-real-table), after Nimish's live review: one flat table, grade switch + stage/topic tags with counts, "Needs you" first,
  10 rows max, no groups/folds/stat boxes; FilterBar takes several segment rows;
  Specs u213/u81/u75/u73/u16/u22/u37/u9 follow.

## Left
- Fold /library into Question bank (its own piece later, coordinator 10 Dec): 36 specs open /library.
- One assessment's copies still paged by 10; its Upload/Check tabs read as untyped actions (P2).
- Failing on main too (not B2): u13-frame BrandMark clear space, u187 #2 (report has no [data-answer]), u187-names-link (/growth map), u51 /make empty-column, u33 stops at /setup/how-it-works locally.
- PR (plan/ux-b2-names), after the live check of the flat table: paper names from the paper's own skills and levels, topic tags only when there is a choice.

## 10 Dec, names-2 (plan/ux-b2-names-2)
- Paper names never wrap: the shortest skill leads (+ N more), a skill name over 26 characters is said as "N skills"; link is nowrap; the full name stays in the title tip.
- "Sr. No." dropped from names (live showed "Sr. No. 1").
- Local: 28 assessments specs pass; u16:134 and u33:95 fail on main too.

## 10 Dec, tabs (plan/ux-b2-tabs)
- /children/assessments and /library carry `<AssessmentTabs />` (from PR 1482) above the Screen, the same as /make.
- Local: screens laptop /library and phone "a paper…" fail on main too; laptop /children/assessments passes when run alone (it failed once under load).
- Levels said once each ("Hard, Medium"), from the live check 15:06 UTC.
