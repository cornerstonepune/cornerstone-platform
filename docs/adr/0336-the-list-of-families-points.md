# 0336 · The list of families says what is open and the next step, and only points

3 January 2027. Status: accepted (Nimish, 2 Jan 2027: "multiple tabs doing different similar jobs"; card "Build all, families first": "Lists only point to that page").
Goal: none — proved by apps/web/tests/u334-one-page-a-family.spec.ts (6) and u145-families.spec.ts.

## Why

The list said a ticket was open, or a parent had paid, and sent the office to three other pages to do something about it. Ticking families opened a second list of
reminders. Somebody with ten families to chase went back to the list after each one.

## Decided

1. **A row says what its family's page says.** Open now is the first thing that waits, in a few words, with how many more; then what is to pay now, how late, and
   one next step. `waits.ts` reads every family at once, in the same order and by the same rules as Open now on the page (`story.ts` holds the shared ones).
2. **The next step is one press.** Sending opens the parent's WhatsApp with the words written; the office presses send there. A payment a parent says they made,
   a cheque and a fee check open the family's page: a list never confirms money.
3. **The tags are what waits**: Payment to check, Late, Receipt to send, the month not booked, Ticket open, Form not back, Detail missing. A tag with nothing under
   it is not shown. With a tag on, a row speaks of that tag's own thing. "Child not in record" is part of Detail missing; "Daycare or clubs" goes, as Daycare, clubs, bus lists them.
4. **Next family.** A family opened from a filtered list says where it stands ("Late, 2 of 7") with Previous and Next family. The list is kept in the browser tab,
   as ids only. Opened any other way, the page shows nothing.
5. **The ticks go**, and with them the second list of reminders and printing the ticked rows: each row now has its own Remind.

## Not decided here

The Fees list's window, the full account, and its own reminder and receipt pages still stand; they go next, as the family's page does their jobs.
