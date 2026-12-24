# ADR 0293: Money and Staff are one line each, and New starts the everyday things

Status: accepted (Nimish, 23 Dec 2026: "from a menu navigation standpoint, the ease and the natural intuition ... is not coming out"; "do everything
right to get this score to 100"; "yes make all change and get them live". The score is docs/ux/nav). Amends ADR 0171, 0216 and 0266.
Goal: none, proved by apps/web/tests/u293-new-money-staff.spec.ts and apps/web/tests/u171-rail.spec.ts
Screens: SO-child-four-tabs

## Context
The map of the console (docs/ux/nav) and the first-time users who walked it lost the same jobs again and again. Salaries, bills and profit sat in School
setup; daycare money sat under Fees; approving a claim sat under the founder's own name; leave, 1:1s and roles sat in three places, none called Staff.
A note about a child, the most common thing an educator writes, had a button on My day and three clicks from anywhere else. The school's documents were
inside School setup, which an educator does not have.

## Decision
1. **Money** is one line: Fees, Daycare and clubs, Transport, Bank tally, Claims, and Salaries, bills and profit, one row of tabs on every one of
   those pages (`components/line-tabs.tsx`, from the one list in `lib/menu.ts`). Each tab shows to whoever holds its right, so the office sees four and
   a founder six. A person who holds one page of it sees that page's own name on the menu, and it opens there.
2. **Staff** is one line: People, Leave and cover, 1:1s, Roles and access. A person's own leave, claims and 1:1s stay in their own menu; for them those
   pages show no office tabs.
3. **New**, at the top of every page: Note about a child, Job for someone, Message to staff, Notice to parents, Payment from a parent, Assessment,
   Answer sheets to upload, Event, Expense claim, Leave. Two clicks from anywhere, by right. Each opens the one place that does it with its form open
   (`?new=…`, `lib/use-new.ts`); only the note has a page, `/new/note`, because it had no place that was not one child's or one educator's.
4. **Documents** has its own place in the menu's foot and in the person's menu.
5. **Every line of the menu is on screen** on a laptop window of 640 px and up: the lines sit closer, and under 760 px the foot is one row of drawings.

No address moved and no right changed: a switch on Roles and access closes the same pages it did.

## Since
24 Dec 2026, from the first-time users' walk on the finished console (58 of 74 jobs reached, 45 before), each missed job walked three times more to
tell a misleading word from bad luck. A link goes where people looked; no page moved and none was added:
- **Bank tally** is **Bank statement**, the words on the paper in a person's hand (they went to Upload payments instead).
- **Stock** has a door on School setup and a link, What is running out, on the Catalogue, for whoever keeps a store. Its line stays in their own menu.
- An educator's **Notes** offers the notes to parents that wait to be signed, beside their own; and My jobs no longer drops out of the tabs there.

## Rejected
- Moving the pages to /money/… and /staff/…: every link, bookmark and test would move for a change nobody sees.
- A "More" fold in the menu: what is folded away is what the first-time users did not find.
- Salaries, Bills and Profit as three tabs beside Fees: nine tabs in one row, for the one or two people who open them monthly.
