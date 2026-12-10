# b2-flat-table

Nimish on live /children/assessments (10 Dec 2026): "this isnt even a table", "never ending tables ... multiple tables stacked".
- Assessments is ONE flat table: no group rows, no folds. Grade switch (own grade first, never every grade), stage and topic tags with counts
  (FilterBar takes several segment rows), opens on "Needs you" (a class, child, week or search shows every stage), most urgent first, 10 rows at most,
  the rest said under it. "Waits for" column and the stat boxes gone (the Next action and the stage tags say them). Class column only when classes differ.
- probe: main's v2.3 already checks group rows, wrapped cells and cut words; this PR adds no probe change.
- Scores (local, probe v2.3 from main): 1440 8 -> 11, 390 9 -> 11 (P3 left: a row or two taller than 44 px, phone cards cut sideways).
- Live check after 1455: names repeated and wrapped ("Multiplication · Multiplication facts and 2 more skills" on three rows). Now: first skill, "+ N more", each level
  (papers on the same skills told apart by level; full list in the link's title); topic said only when rows span topics; topic tags only when there is a choice.

- names-2: paper names on one line (shortest skill leads, long ones said as "N skills", full name in tip); "Sr. No." removed. From the live check 13:58 UTC.
