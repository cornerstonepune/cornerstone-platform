# 0171 — The menu is a left rail, grouped by job

Date: 2026-12-08
Status: ACCEPTED (Nimish, 8 Dec 2026 02:39 UTC, decision card "Move the menu from the top bar to an Uptimo-style left
rail?": "Left rail, grouped by job"). Drawing: `design/wireframes/SO-menu.html`.
Goal: goals/uxn3-the-menu.yaml
Supersedes: CP-66 (the menu in the top bar, 17 Nov 2026) and CP-65 (one line per section, no groups). Narrows Nimish's
22 Oct 2026 "the same menu for everyone": every person still may open every page their access allows; the menu shows
the groups of their job.

## Context
The top bar held seven sections (My day, Timetable, Children, Assessments, Curriculum, Money, Stock) and Setup in the
person's menu. Since 5 Dec the School-OS slices added fee desk `/fees`, payment upload `/fees/upload`, bank tally
`/fees/bank`, daycare desk `/fees/care`, families `/setup/families`, parent tickets `/children/parents`, and in flight
receipts `/fees/receipts`, register `/children/register`, leave `/staff/leave`. None is in the menu: the office reaches
`/fees` by typing it. Fifteen destinations do not fit one row at 1280 px. The Uptimo look (ADR 0153) frames pages
with a left rail (argus `apps/web/src/ui/v2/shell.tsx`).

## Decision
1. **A left rail** replaces the menu in the top bar. From 901 px it is a thin strip of icons (60 px) that opens over the
   page, never pushing it, on hover and keyboard focus (Nimish, 8 Dec 2026 05:46 UTC: "a thin icon strip by default ... opens
   when the mouse is hovered over there; so for most part the whole page is fully accessible"; first built open from 1280 px,
   PR 1208). Under 901 px it is the tab bar at the foot (four lines of the person's job + More, a sheet with the rest). The
   top bar keeps search and the person's menu; the logo (the mark) moves to the rail's head.
2. **Groups, in this order**, each with a small heading:
   - **Today**: My day, Register, Parent tickets
   - **Teaching**: Timetable, Children, Assessments, Curriculum
   - **Office**: Fees, Daycare and clubs, Receipts, Families
   - **Staff** (a coordinator) / **Me** (anyone else): Leave and cover / Leave, Claims, Stock
   - foot: School setup (the coordinator), Help
3. **Which groups a person sees** is read, never stored: *teaches* = role coordinator, classes today, or *office*;
   *office* = `public.my_reach('staff') = 'all'` (`namesMayShow`). (Amended 8 Dec on review: the 'everything' group
   holds head, mentor, curriculum team and deputy coordinator, who teach without a class grant, so it keeps Today and
   Teaching. An office person who sees only Office waits for a signal narrower than the group.) Today and Teaching need *teaches*; Office needs
   *office* (a person in the office who does not teach also gets Register in Office); Stock needs a store
   (`stockCampuses`, as CP-82). No new role or column: the grants already say it.
4. **A line appears once its page is on main.** Receipts, Register and Leave are listed in `lib/menu.ts` by the PR
   that adds their page, or by this slice if they are already on main when it merges. A test fails a line whose
   route has no `page.tsx`.
5. **Not menu lines**: Upload payments and Bank tally are buttons on Fees; the Check page is reached from its
   assessment; the parents' own `/parent` is not a staff page. `/money` is staff expense claims: its line reads
   **Claims**, the page keeps its address.
6. **Counts**: only My day carries a count (docs/ux-rules.md rule 5), as today. Counts on Register, Parent tickets,
   Daycare and Leave are a later slice.
7. Lit line: the longest matching prefix, as `locate()` does now.

## Consequences
- `apps/web/tests/menu.ts` and the specs that read the bar (`nav[data-topnav]`) read the rail (`nav[data-rail]`).
- `components/frame/top-nav.tsx` becomes the rail and the tab bar; `app-frame.tsx` becomes a two-column frame.
- Tokens only (`--menu`, `--menu-ink`, `--menu-hover` already exist). No raw values.

## Open
- Does the office (Karthik) have a staff login? Without one the Office group has no one to show to but the coordinator.
- Counts per line (item 6).

## Amended 2026-12-10: a strip by default, widened by a toggle, never a hover overlay
Nimish, 10 Dec 2026 (screenshots of /setup/families): "something is weird with the left menu navigation; its like one appears above the other".
Then: "we want something that shows icons when collapsed so that the content has proper page space; so keep the visiblity of menu dynamic and smooth".
The 8 Dec strip opened a 232 px labelled copy of itself over the page on hover, so a second menu sat on top of the first.
- From 901 px the rail is a 96 px strip by default, each icon with its short name under it (ADR 0213 P7). Hover opens nothing.
- A toggle at the rail's foot, and the "[" key, widen it to 232 px with group headings and names. The page moves over; nothing is drawn over it.
  The width eases (`--motion-fast`, none under reduced motion).
- The choice is kept in the `cs_rail` cookie, read by the server frame so the first paint is already right.
- Under 901 px the tab bar, unchanged.

## Amended 2026-12-10 (evening): each place in one spot
Nimish: "within fees page - if we have daycare, receipts etc. as sub tabs - why have them in the menu?"
- Daycare and clubs and Receipts are no longer menu lines: they are Fees' tabs (app/(app)/fees/layout.tsx), as Upload payments and Bank tally already were.
  On those pages the Fees line is lit.
- The rights `care` and `receipts` stay; each page still checks its own. A person holding either (without `fees`) still sees the Fees line (`opens`).
- Checked the other lines: Notices, Leave, Claims, Stock and Families are not tabs anywhere else.
- On a short screen the menu's lines scroll under a soft fade at the foot instead of a hard cut, with no scrollbar.
