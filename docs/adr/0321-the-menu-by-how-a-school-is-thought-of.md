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

## What it costs

Giving a new educator a login takes two presses, not one (School setup, Staff). It is done a few times a year and Nimish asked for it there. Every other everyday job of `docs/ux/nav` takes as many presses as before; checking who has booked daycare takes one fewer.
