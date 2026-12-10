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
