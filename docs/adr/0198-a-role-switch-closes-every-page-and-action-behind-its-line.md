# 0198 — A role's switch closes every page and action behind its line, and each stakeholder's console is defined

Date: 2026-12-09
Status: ACCEPTED (Nimish, 9 Dec 2026 11:55 IST, priority b: "the consoles for different stakeholders are properly defined
with access controls and all sorted"; 07:07 IST: threads take their own recommended answers and merge once green).
Goal: goals/so-every-page-checks-its-right.yaml
Builds on ADR 0174 (each role is a set of switches) and ADR 0171 (the rail, one line per right). Changes neither's rows.
Matrix: https://claude.ai/artifact/TB842BHmHxvGpmfJxZePVk (who sees what, 9 Dec).

## Context
Read on 9 Dec from main 0242c0f and the live roles:
- ADR 0174 made each menu line a right, but only the line's first page checked it. 58 other pages (a family's fee
  page, the bank tally, payment upload, receipt print, claims approve/pay/rules, stock buy/count, a class, a child,
  growth, reports, every assessment's pages, make, library, the question bank, skills, skill sets, staff, classes)
  checked nothing but the sign-in. A switch turned off hid the line; the pages stayed one address away.
- 26 files of server actions (curriculum edits, growth, notes, library, make, reports, materials, catalogue, classes,
  staff, the parts of daycare, families and parent notes added later) checked no right.
- Fees, Daycare, Receipts and Families check "whole-school staff reach" before the right, so a person without the
  right reads "Not one of your classes", not "Not yours to open".
- The Office role has no My day; sign-in sends everyone to /my-day, so the office would sign in to a refusal.

## Decision
1. **One map, `lib/page-rights.ts` `rightOf(address)`**: the menu's own map (an address belongs to the line of its longest
   prefix; the line's key is the right's code), with the few addresses the menu puts elsewhere named there (Roles and
   access: `roles`; Timetable rules and materials: `timetable`; Staff and Classes: `families`, the school's records
   of people (ADR 0194), held by everyone the whole-school staff reach let in before; "taught" said of a topic:
   `curriculum`; voice notes: `today`). Open to every member of staff: Setup's own page, How it works, the Guide,
   Report a problem, the refusal page, and the Catalogue (Claims and Stock both pick from it). School setup's cards
   show only what the person can open.
2. **Every page checks it** (`needRight(code)`, or the existing in-place `requireRight`), and **every server action**
   (`mustHold(code)`), before anything else of theirs. A page refused lands on "Not yours to open" with nothing of it shown.
   The "can do" rules (who signs, approves, decides) stay where they are and are checked after it.
3. **Unchanged:** Fees, Daycare, Receipts and Families still refuse on the staff reach before the right (their own
   tests name that refusal); the wording of that refusal is left for the "can do" PRs.
4. **Landing**: `/` and sign-in go to My day when the person holds it, else the first line of their rail (the Office:
   Attendance), else the Guide.
5. **Proof**: `tests/u198-every-page-checks-its-right.spec.ts` fails a page, action or route handler that skips its
   check (read from the files with comments taken out, @core), and walks every fixed page as the office, an educator, a person with only Leave and Claims, and
   the coordinator, expecting open or refused exactly as their roles' rights say.

## Consequences
- Nobody's rights change: every live holder already holds the right of every page they use. A person who opened a
  sub-page by address without its line's right (none known) is now refused.
- A new page or action without its check fails CI at once; a new address outside the menu must be named in
  `lib/page-rights.ts`.
- Next (separate PRs): narrow Mentor, Special educator and Curriculum team (nobody holds them) off fees, families,
  daycare and receipts, and add a Curriculum lead role (asked by the curriculum thread); then move each "can do" config
  list onto a switch, one per PR.
