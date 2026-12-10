# Handoff: UX batch B6, setup pages (ADR 0213)

Thread "Redesign setup pages". Converting /setup and /setup/* (minus /setup/curriculum/studio, owned by the Curriculum Studio thread) and /skill-sets/[code]/edit to the kit.

## Done so far
- /setup: the area cards are now one grid (Area | What it holds | Now | Open <area>). Waiting-in-setup and the year are fact pills. Changed lately is a grid. lib/setup-overview.ts no longer runs the curriculum gap, bank totals or skill counts the page stopped showing; it was 11 s on live.
- /setup/families: kit facts instead of the brand strip; one fee column per year (paid, bar, due); daycare and tickets in one column; no Details column (the name opens the panel). Rows are grouped "Next year to fix", then by the eldest child's class. Select-many: "Fee reminders on WhatsApp" (kind send) lists the ticked families, each with an "Open the chat" link to /fees/<id>/whatsapp, which the office sends by hand; nothing is sent from the page. "Print chosen" uses the kit's PrintChosen (PR 1422). Not-in-record reasons are short names with a tip; "Mark dealt with" is a typed sign action.
- /setup/staff: one table folded by role; Add a person is a typed make action; grant changes are a grid.
- /setup/roles: the role list is a grid folded School-wide / Class roles; the switches and whose-records choices are table rows; the editor and menu preview are unboxed.
- /setup/classes: shorter purpose line. /setup/how-it-works: facts pills, shorter purpose.

## Left / known
- P3 borders, 52 px rows and P7 breadcrumbs fail on every DataTable page until kit PRs 1419 (B2) and 1421 (B3) merge.
- how-it-works keeps its step cards (articles): tests/workflows.spec.ts pins `article` per step; converting needs a plan-branch test change. "taxonomy"/"rung" come from workflows.json text.
