# 0338 · Daycare, clubs and the bus are one list, and a child's week is changed on the family's page

3 January 2027. Status: accepted (Nimish, 2 Jan 2027: "multiple tabs doing different similar jobs"; card "Build all, families first": "Daycare, clubs, bus become one list",
"Lists only point to that page").
Goal: none — proved by apps/web/tests/u167-care-desk.spec.ts, u272-transport.spec.ts (1, 2, 4, 5), u282-care-waits-for-the-parent.spec.ts (1, 4) and
u285-booking-link-in-one-press.spec.ts.

## Why

One child's daycare sat in seven places: Bookings, Claims, Clubs, Tell parents, Rates, Transport, and since ADR 0334 the family's page too. To get one child booked and paid the office
looked in four of them, and each told a part.

## Decided

1. **One list, one month.** `/fees/care` opens on this month: each child's daycare week, club or bus, what it costs, where it stands, and one next step (send the booking link, check a
   payment, send the invoice). Tags with counts filter it: Not booked, To check, To pay, Daycare, Clubs, Bus. It changes nothing itself.
2. **A child's week, clubs and bus are changed in one window on the family's page**: book, change, cancel, join a club, put on the bus, stop the bus, charge the late fee. "Change" and
   "Book it" on the list open that window on that month.
3. **Gone**: the tabs Bookings, Claims, Clubs, Tell parents and Rates, and Transport's own page. Every old address still works.
4. **Prices are the school's, so they sit in School setup**, Daycare and bus prices: the price by age, the days parents can book, and the bus routes.
5. **The list may point at a parent in any month still open to parents**, so "Send booking link" works for January while January is kept open (ADR of 1 January, `care.late_close`).
6. **"Not booked yet" means what the list means.** A reminder to those who have not booked counted only children the December move had written down as waiting. From February
   nobody is written down, so the reminder would have reached no one. It now also counts a child who was booked last month and about whom nothing was said for this one. One
   function decides it (`internal.message_audience`), and "Email the N not booked" opens the notice with that list chosen.
7. **The Message window stays open while the reminder is on its way.** A person who pressed Message in the first second saw the window close by itself: the button was swapped for a new one
   when the reminder arrived. Only the inside of the window waits now.

## The tests

Tests that pressed the removed tabs now press the list and the family's page. What they prove about money and refusals is unchanged: the fee of a changed week, a late fee charged once, a claim
counted once, a stopped bus reversed, an educator refused. That includes the hidden test `holdout/u167-care-desk`: its steps follow the new page; its amounts and refusals are the same.

## Not decided here

- The office still cannot take a child out of a club; the parent can, before the month is booked. That was so before.
- Putting a child on the bus takes four presses from My day (Families, the family, Change, Put on the bus), as it did. It happens about once a year for a child, so it is not on the list of
  everyday jobs.
