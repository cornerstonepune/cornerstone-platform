# 0216 — The menu is short: one line per place, the person's own pages in the person's menu

Date: 2026-12-11
Status: ACCEPTED (Nimish, 11 Dec 2026 02:14 UTC, decision card "Build the shorter menu shown in the mock: 13 lines down to 8?":
"Build it as shown"). Drawing: `design/wireframes/SO-short-menu.html`; mock on the live page: `/mnt/project-files/menu-short/`.
Goal: goals/uxn3-the-menu.yaml
Amends: ADR 0171 (the left rail grouped by job), item 2 (the groups).

## Context
Nimish, 11 Dec 2026: "we might have to rethink on the menu - has become too long". Measured on live as the owner at
1470 × 745: 13 rail lines in four groups plus School setup, Help and the toggle; widened, the rail's body was 818 px of
content in 508 px, so Families, Notices, Leave, Claims and Stock sat below the fold. The person's menu repeated Setup and
its five pages, and Help as a bare icon. Three of the lines were pages of one place (Families, Parent tickets, Notices:
the school's side of its parents) and three were the person's own (Leave, Claims, Stock).

## Decision
1. **A line is a place you open most days.** A page that is a tab of another page is never a line (already so for Fees'
   tabs, 10 Dec 2026).
2. **Parents** is one line: Families, Parent tickets (tab "Tickets") and Notices are its tabs (`components/frame/parents-tabs.tsx`),
   each shown only to a person whose rights open it. The sections keep their own keys and rights (`tabOf: "families"` in
   `lib/menu.ts`), so Roles and access, `rightOf` and every page's check are unchanged. The line opens the first tab the
   person holds and sits in that page's group: the owner's and the office's Parents is in Office (Families first); an
   educator's is their tickets, in Teaching.
3. **Two groups**: Teaching (My day, Attendance, Timetable, Children, Assessments, Curriculum) and Office (Fees, Parents).
   Today and Staff / Me are gone as rail headings (`RAIL_GROUPS`); the rights' own groups (`GROUPS`, Roles and access) stay.
4. **The person's own pages** — Leave, Claims and, for a keeper of a store, Stock — are in the person's menu
   (`mineFor`), never on the rail. On them no rail line is lit.
5. **The person's menu** drops Setup's five pages (the Setup page lists them) and keeps one Setup link and Help, labelled:
   on a phone the tab bar has no foot, so this is the only way to them there.
6. Attendance stays a line: class educators take it every morning.

Result: owner 13 → 8 lines, educator 9 → 7, office 7 → 4 (default rights). The widened rail fits 745 px without scrolling.

## Consequences
- Specs changed with this ADR: `tests/menu.ts` (SECTIONS, GROUPS, new MINE), u171 tests 2, 3, 4, 6, 8; u174 test 5;
  u123 tests 4 and 5; u74 (Timetable rules, the person's menu link).
- The probe's P7 (a lit menu link) has no lit rail line on Leave, Claims and Stock; their link in the person's menu carries
  `aria-current`.
