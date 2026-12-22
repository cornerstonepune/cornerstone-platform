# Handoff: child-four-tabs (19 Dec 2026)

- What: ADR 0268 (console by role, batch B3). `/growth/<id>` has four tabs: Overview, Learning (parts Papers · Next checks · Objective map),
  Notes, Reports (parts Report card · Parent report). To check is a banner with Check on every tab; attendance is a "Present N%" chip and
  grade and class an "Edit grade and class" link in the header; "Add a note" (the ADR 0240 observation dialog) is in the header. Old
  `?tab=` addresses still open their view.
- Overview adds "What adults saw": up to 3 findings (red, pattern, strength) from the child's notes, link to Every note.
- Photos: not taken. No photo store for observations exists; the dialog says so. The council's "Note or photo" waits for one.
- Trap found and fixed: `observations_of()` raises when the person lacks learning reach (or the child row is gone). The page reads it with
  `.catch(() => null)` and then shows no "What adults saw" and no "Add a note", never a page that cannot load.
- Proof: tests/u268-child-four-tabs.spec.ts (3 tests, passes run after run); u20, u36, u71, u6, u7, u240 updated in the plan commits.
- Failing locally before and after this change (not this PR): u13 route walk + u62 menu (Work line), u43 phone off-screen and u45/u51 on
  Assessments, u49 "/" (My day Wi-Fi/Work), u68 rail badge when run after u16/u2.
- Review (fresh subagent) fixes: header chip + Edit moved to the action row with 44 px targets (the eyebrow row truncates on a phone);
  only one link says aria-current="page" (a tab with a part open says "true"); `?tab=reports` goes to /report; the report card passes
  the parent report's word. Left as is: the parent report page does not repeat its state on the tab (it says it on the page; u7 reads
  that word once); the sentence's "N answers waiting" link stays beside the banner (u71 pins it).
- Done 19 Dec (second PR): the Objective map, Report card and Parent report carry the To check banner and "Add a note" too, from one
  part `growth/[id]/child-bar.tsx` (ToCheck + childBar). On the Report card its own "N of M answers still wait" notice is the banner and
  carries Check (two notices broke u6's single status). The attendance chip and Edit stay on the main page's header only. u268 tests 3-4.
- Drawing: design/wireframes/SO-child-four-tabs.html.
- Live check 19 Dec 06:45-06:55 UTC (Nimish's Chrome, read-only): Overview, Papers, Next checks, map, Notes, report, parent load on a real G2 child; 390 px: 4 tabs fit, no sideways scroll, header buttons 44 px. One ?tab=papers fetch returned 500 once, then loaded (not reproduced). Found: a tab with a part open (aria-current="true") was not underlined: kit CSS styled only "page"; fixed in blocks.css.
