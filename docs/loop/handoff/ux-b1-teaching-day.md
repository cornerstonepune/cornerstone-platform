# Handoff: UX batch B1, teaching day (ADR 0213)

Thread "Redesign teaching day pages", PR 1426. Converts /my-day, /notes (+[id]), /period/[id], /make (+[section], week), /timetable (+materials) to the kit.

## Done
- /my-day: lessons are a grid (Time, Class, Subject, Lesson, Taught, Next); a lesson's name opens its prep in the right panel. Waiting work is `components/lane-table.tsx` (LaneTable, B1's kit part): one grid grouped by urgency, each row with a typed next action. Uses B7's Section.
- /notes: one grid (When, Activity, Class, By, State, Children named, Next); the board view is retired. Confirm is a typed sign action that opens the note in the panel.
- /period/[id]: typed make/upload/check actions; "Mark the class" with a level tip.
- /make, /make/[section], week: Sections with tips for "home assessment" and "class paper"; typed sign/make actions.
- /timetable: the two link cards became one line of links; today's header uses the action wash, not a second primary. /timetable/materials: shorter purpose.
- Kit: ActionLink/ActionButton take `className`; KCard.action takes `kind` (lib/my-day.ts maps work kinds to the 8 action kinds); Tip 24 px.

## Left / known
- Old board tests: updated in this PR (see below).
- /make/[class] fails P4: Nimish (24 Oct) wants no approve-all on home assessments.
- /period child squares (ClassGrid) are a card grid; u128 pins them as tap cards. Recommended: keep.
- today/shrinking.tsx stays: parked on purpose (u65).

## Tests updated (Nimish's card, 10 Dec 11:48 UTC: "Yes, update them in the PR")
- u107 #8 #9, u65, u95, u76 now check the grids (LaneTable rows, one notes table, no board); u128 #2 allows --text-secondary (typed action buttons, ADR 0213).
- Fixed on the way: the kit's `.b-selbar` (select-many bar) overrode the lesson's level bar on phones (position sticky instead of fixed, so it sat under the tab bar); the phone rule is now `.b-selbar[data-level-picker]`.

## Round 2: live sweep gaps (10 Dec PM, coordinator's 1440 list; Nimish's card 13:45 UTC: "Yes, update them in the PR")
- My day: three tabs (Lessons, Waiting on you `?show=work`, Notes; `app/(app)/my-day/day-tabs.tsx`), one table each. A work filter in the address (kind, group, subject, class, lane, all, `open=wait:`) opens the work tab. Stages are tags with counts (`lane`); each stage shows 2 rows with "Show all N" (`?lane=` shows 10, `&all=1` every row). Rows were 70 px because the old kanban rule `.b-kitem .b-kact { height: 3rem }` hit LaneTable rows: scoped to `li.b-kitem`. Lessons table is `wide`. Tip for sign off / home assessment / class paper. "1 notes" fixed (stat order).
- Notes: titled My day (menu), DayTabs, state tags with counts instead of the State select.
- Make: one table at a time (`view` tag: Home assessments / Class papers to approve), title "Assessments" (menu); `components/assessment-tabs.tsx` + `make/layout.tsx` (B2 may add `<AssessmentTabs />` to /children/assessments and /library). Class chips link (GradeChip href, PR 1464). /make/custom with no child redirects to /make (was 404).
- Timetable build: the class cards are one Classes table (chip links to the class's build).
- Timetable rules: kind tags (Period times, Fixed slots, Blocked days, Subject limits, History of edits), one table per tag, the add form of that kind under it; Grade column and side counts card removed. Fixed slots grouped by period and text ("Mon to Fri, both weeks"): 70 rows to 7; Edit opens each slot's own Save/Release. Saves return to their kind (`actions.ts`).
- Timetable grid: the kit's typed-action class `.b-act` collided with the grid's activity-name span (button look, clipping, extra fills): renamed `.b-cact`; subject tags wrap instead of being cut.
- Delayed: the week's ledger folded under the list (Details, open after a move); selects 44 px on phones, ticks 24 px, tip for "place".
- Kit: SectionTabs `current` (page names the lit tab); bottom-bar tabs carry `aria-label` (P7 read "My day 44 waiting"); compact `.select` in desktop rows.

## Round 2: checks
- Local sweep (probe v2.3, copy DB): my-day, my-day work, notes, timetable, build, rules (all tags), delayed 12/12 at 1440 and 390. Make 12/12 at 1440; at 390 5.5 screens with 19 test classes in the copy (196 px phone cards): measure on live.
- Specs run: m1-14a, u74 (rules, history), u107, m2-make-papers, u110, u102, u15, u96, u60, u13, m1-04, u95, u76, u65: 96 pass. Failing, and failing on main too (not this change): u74 #263 (rail foot text "SetupSchool setup", since #1446), m1-04 #81 (`.b-progress` is not inside the card link since LaneTable), u96 #122 (no "My tasks" heading since Section), u65 #77 (a card with no typed action in the copy's data). All nightly-only.
- Not verified: live. Re-measure on live once the speed thread clears it.

## Round 2, live re-measure (10 Dec ~15:40 UTC) and PR 1488

- Live after PR 1482: notes, make, build, rules tags 12/12 at 1440 and 390. Scores per page: docs/ux/log/2026-12-10-b1-live-fixes.md.
- PR 1488 fixes the live fails: My day Subject column 13rem (a wrapped subject made a 54 px row), phone-card counts wrap
  (`table.list td .b-progress`), Delayed lessons = Day tags with counts, one "When" column, 15 rows then "Show all".
- Open, Nimish's call (card 15:35 UTC): Timetable 10/12 on live. 8 subjects give 21 fills (card tints + Lessons-by-subject
  bar, pinned by u87 #141) and the 14-period week grid runs 1.6 screens without a heading. A probe change exempting the
  subject scheme from P11 was refused by auto mode: only Nimish can make or approve it.
- Live at 390: resizing the Chrome window does nothing; probe a 390 px same-origin iframe instead (tab must be active).

## Timetable colours (Nimish card 10 Dec 16:02 UTC: "Subject colours count as one scheme")

- Probe v2.4: P11 skips `[data-subject]` like `[data-action]` (GOAL.md P11 line says so). PR 1488 merged 16:02 UTC (79e815a).
- Week view drops the Lessons-by-subject bar (Time by subject has it); u87 #141 now checks it is absent (renamed: no goals cite it).
- PR 1494 merged 16:21 UTC (7bb66ef). Live after 1488: Delayed 12/12 at 1440 but 4.5 phone screens (15 cards of 184 px).
  Follow-up: the tick moves into the "Move · when" cell, so a card is 136 px (simulated on live: 12/12, 3.6 screens). u102 5/5.
  Local trap: u102 #6 fails on a re-run because its class grant stays: end old 'u102 test' grants (valid_to) first.
- Live 17:00 UTC: all B1 pages 12/12 at both widths except Timetable 11 (week grid 1.8 screens, no heading). Coordinator: don't
  change the probe again; sticky day row + real group headings. Follow-up: each fixed band's name is an h3 (the band heads the
  periods after it), and the week's day row is sticky at >=1024 px (week box overflow visible). Simulated on live: 12/12, 0.7.
  m1-09 #43 #127 fail locally on main too (chips from local data), not this change.
