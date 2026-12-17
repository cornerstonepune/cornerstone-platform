# ADR 0248: Daycare and clubs ready for real parents

Status: accepted (Nimish, 17 Dec 2026 09:03 IST, thread "Test daycare booking end to end before parents": "check for the
flows and you also ensure that there are no bugs ... get this live to parents")
Goal: none — proved by apps/web/tests/u248-daycare-go-live.spec.ts
Screens: SO-care (Bookings gains one column, the desk one tab), SO-families (Children gains one column), SO-parent-console
(Fees: "Coming up"; daycare page: the birthday notice). Waived SO-* drawings, as screen audit batches 1-4.

## Context
Walking the live site on 17 Dec as the demo parent (signed in by Copy sign-in link, as a real parent would), booking two
January daycare months, changing one and joining Chess showed that booking works and the fee is right, and four gaps:
1. 11 children on the roll have no birthday. With none there is no age band, so `care_book` refuses; the parent filled in a
   whole week, pressed Book, and read "That could not be booked" with the week wiped. Nobody but the class-list import
   could add a birthday.
2. `pii.parent_pay` lists only lines due today or earlier. A January month is due 31 Dec, so on the 17th the Pay button on
   Home led to "Nothing is due now": no way to pay ahead.
3. The office's desk listed daycare bookings with nothing saying who made them, and club places nowhere.
4. The Families page's daycare column and count read this month only, so January's bookings stayed out of sight all December.

## Decision
1. The office adds a MISSING birthday on the family page (Children › Birthday › Add birthday), through
   `pii.office_add_birthday(tenant, child, date, actor)`: refuses a birthday already on record (records process, not a press),
   a date over 18 years ago or in the future, or another school's child. `pii.child.birthday_by` keeps who added it.
   The page learns only yes/no (`pii.child_birthday_known`), never the date.
2. The parent's daycare page, for a child with no birthday and no booking, shows only "Before you can book, the school needs
   <first>'s date of birth ..." instead of the week.
3. Fees (`/parent/pay`): when nothing is due now, the charges falling due by the end of next month, less money already paid ahead,
   show under "Coming up" with "Due by <date>", and How to pay and After you pay show for that total. Front end only: built
   from `pii.parent_statement`, which already holds every charge. The pay link (ADR 0227) is unchanged: it is for what is due.
4. The desk's Bookings tab gains "Booked": by parent / by office, the day the standing version was made, "changed" when it
   replaced an earlier one.
5. The desk gains a Clubs tab: every club place covering the month, newest first: child, club and campus, days and times,
   the month's fee, joined by parent / office and when, until when.
6. Families: a child's daycare and clubs are this month's, else next month's once booked; the count counts both months.

7. A club month is due on the last day of the month before, as daycare is (Nimish, 17 Dec 09:21 IST: "make 31st a due date
   in that case"). `club_charge` changes; the club lines already charged for a month still to come are moved by a reversal
   and the same line again (fee_charge is append-only; a parent's statement shows neither the reversed line nor its reversal).

8. "Next payment" on the parent's year card skips a due date whose lines add up to nothing. Found on live after item 7: the
   moved line and its reversal both sit on 25 Dec, so twelve families read "Next payment ₹0 on 25 December".
   `pii.parent_account` keeps its columns; proved by packages/engine/tests/test_parent_desk_access.py.

## Rejected
- Letting the parent type the birthday: the age band sets the rate (a younger child pays more), so the record stays the
  office's.
- Changing `pii.parent_pay` to list future lines: a database change for what the statement already holds; and the pay link
  should keep showing only what is due.
- A notification to Karthik on every parent booking: the Booked column and the Clubs tab answer "what came in"; an alert
  can follow if he asks for one.

