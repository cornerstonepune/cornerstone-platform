# 0321 — The menu follows how a school is thought of, and staff is set up in School setup

Date: 29 Dec 2026. Status: accepted (Nimish). Amends ADR 0171 (the rail is a strip by default), ADR 0266 (its headings), ADR 0293 (Staff is a line;
Daycare and clubs and Transport are tabs of Money).

Goal: none — a person finds a page under the heading they would look for it by, reading names and not drawings;
`tests/u171-rail.spec.ts`, `tests/u293-new-money-staff.spec.ts` and `tests/u13-route-walk.spec.ts` hold it.

## Why

Nimish, 29 Dec 2026: "office mein, so we have office within which you have family, money, and staff. Like, family and staff are two kinds of people, and money is certainly somewhere some kind of a finance thing here, right? The setup, staff and all should be in the part of school setup." He saw the new map drawn (SO-console-rearranged) and answered "mostly approved" and "yes go ahead".

## What

1. **Five headings**: Today (My day, Messages), People (Children, Families), School day (Attendance; Timetable; Daycare, clubs, bus; Events), Learning (Curriculum, Assessments), Money. The foot holds School setup, Documents and Help.
2. **The menu is open where there is room** (1400 px and wider, so a 1280 px laptop keeps its width for the page), each line a drawing and its name. Narrower, it starts as the strip of ADR 0213. The toggle and "[" still fold and open it, and the choice is kept, under a new cookie name so that an old fold does not hide the new menu.
3. **Daycare, clubs, bus is a line of the school day.** Who stays, who is in which club and who rides which bus is asked every day. Its pages keep their addresses. What is owed for them stays Money's, on Fees.
4. **Staff leave and cover is a tab of Attendance**: who is away today, of the children and of the staff, is one question. A person's own leave stays in their own menu, with no office tabs.
5. **Staff, Roles and access, and 1:1s are the first part of School setup**, whose page is five parts: People who work here, Classes, Money rules, Supplies, The console. Families, Fees and Documents left it: each has its own line.
6. **The page's title stands in the top bar**, on the line of the search, so that a page's first row is its own content.
7. **The search opens a School setup page by its name** from anywhere, so "staff" is still one word away.
8. **One order at the top of every page** (added 30 Dec, page check 174 to 178): the tabs a page shares with the pages beside it, then its title, then its own tabs. On a phone, a page that is itself one of those tabs leaves out Back and the path, which only said the lit tab and the title again.
9. **One name for one place** (added 30 Dec): School setup is "School setup" in the open menu, the strip, the phone's More and the person's menu. The page behind the tab "Staff leave and cover" has that title for whoever decides leave; a person who only asks reads "Leave", as in their own menu.
10. **More holds the foot too** (added 30 Dec): on a phone, School setup, Documents and Help sit under a line at the end of More. Money, which has no heading of its own, stands under a line as well.
11. **A page that is a line of the menu has no path above its title** (added 30 Dec, page check 7): the lit line says where it is. Families, Assessments and Curriculum said "People ›" or "Learning ›", which are headings and open nothing. Every page under a line keeps Back and its path.

## What it costs

Giving a new educator a login takes two presses, not one (School setup, Staff). It is done a few times a year and Nimish asked for it there. Every other everyday job of `docs/ux/nav` takes as many presses as before; checking who has booked daycare takes one fewer.
