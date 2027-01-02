# 0339 · My day is one list of what needs you

3 January 2027. Status: accepted (Nimish, 2 Jan 2027: "multiple tabs doing different similar jobs"; card "Build all, families first": "My day, Families, and Daycare, clubs, bus
become one list each", "Lists only point to that page").
Goal: none — proved by apps/web/tests/u339-my-day-one-list.spec.ts, u107-my-day.spec.ts, u263-today.spec.ts, u260-on-me.spec.ts and u267-on-me-records.spec.ts.

## Why

My day had four tabs (Today, My jobs, Waiting on you, Notes) and Today itself had five boxes. A late parent message, a job and a paper to upload each stood in two or three of them, with
different counts. What waits with families (a payment to check, a receipt to send, fees late) was on none of them, so the office had to go and look.

## Decided

1. **One list.** Every thing that needs the person is one line: what it is, whom it is about, when, and one next button. Late first, then today, this week, later. Nothing stands twice.
2. **Tags with counts cut the list**: Late, Families, Classes, Staff, My jobs; and two lists of their own, Asked by me and Done this week. A class narrows it. No tabs.
3. **Someone who teaches has the day's lessons above the list.** Another day shows that day's lessons alone; what needs them now is on today.
4. **Families' money and bookings are in it**, by the one rule the list of Families uses (`waitsOf`, ADR 0336), so the two can never count differently. Up to three families are named,
   each with its own button; more are one line that opens Families on the same tag.
5. **A leader has one line for each kind of class work**, an educator one for each kind and class. A line with several opens them on the right.
6. **Opening My day leaves no line in the access log for families**: it reads the family's own name and no child's.
7. **Notes is a page of its own**, with a way back to My day. It was the fourth tab.
8. **Gone**: the four tabs, the boxes, the school's figures on top (what waits is a line now; children in today is on Attendance), the "Record a note" line (Record is on each lesson), and the folded note "What the system knows
   this week", which asked nothing of anyone: where a class stands is on Children and on Assessments.
9. **Old addresses still work**: `show=onme`, `show=work`, `type=`, `lane=done`, `kind=`, `group=`. Phone alerts and messages keep the address they have.

## The tests

Tests that pressed the removed tabs now read the one list. What they prove is unchanged: a late job stands first, a done one is gone, a duty has no Done, an educator sees her own classes only,
the clash line opens the clash. The checks on the removed note went with it (s41, u96, one line of u163). u49 names what Work's own switch
keeps from an educator on My day (Add a job, the assistant's box), which stood on a tab before; u82 reads the menu's count against the list's notes lines.

## Not decided here

- The number beside My day in the menu still counts notes waiting for a yes, as before. It is not the length of the list.
- A staff member's page, a test's page and a lesson's page come next; the lines will point to them.
