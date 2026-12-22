# 0266 — The console menu by role: Today, Classes, Lessons, Office

Date: 2026-12-19. Status: accepted (Nimish, 19 Dec 05:22 UTC: "you have my go on the menu part"; SO-* screens waived).
Goal: none. Proved by tests/u171-rail.spec.ts, u174, u186 and u198.

## Why
Nimish, 19 Dec 2026: grouping is chaotic. Notices sat under Parents, staff chat had no line, and clicking a parent from a
family opened Fees. A two-person council (a first-time educator, a teacher-psychology expert) scored the map; the blueprint
page is https://claude.ai/artifact/32Bo1WGREdRXyXjfjdEmrk (v2).

## Decision
1. **Four headings by when a person needs them**: Today (My day, Events, Messages), Classes (Children, Attendance),
   Lessons (Assessments, Curriculum, Timetable), Office (Families, Fees, Leave, Money, Stock). A heading shows only when the
   person holds a line under it.
2. **One Messages line.** Parent questions (tickets), Staff chat and Notices fold into one rail line; its pages share the
   tab row of ADR 0265 (Parents · Staff · Notices). Talking with anyone happens in one place.
3. **Families is its own line** in Office; it is no longer a tab of a Parents line.
4. **A family's home is the family page** (`/setup/families/<id>`), Fees second. A name opens who the person is, never a
   bill.
5. **Phone bar: 4 + More**, in a fixed order: My day, Children, Assessments, Messages; the rest under More.
6. **Landing page** prefers Attendance when the person holds it and has no My day (the office), else the first line.
7. "My day" keeps its name for now (17 specs pin it); the Today screen thread may rename it.

## Not done here
Search-and-ask box (next slice), the child page's four tabs, the family Parents tab, the Messages page itself (ADR 0265, other
threads).
