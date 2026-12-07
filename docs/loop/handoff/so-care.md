# Handoff: SO-care drawing (daycare and after-school booking, parents and office)

Date: 2026-12-07. Plan only: one wireframe, no code, no migration, nothing on live.

## Done
- design/wireframes/SO-care.html: parent home (school and daycare / daycare only / school only), book next month (week grid,
  hours over school days, fee once per child-month), window closed, pay + screenshot claim, clubs; office /fees/care
  (payment claims queue, month's bookings). Built on ADR 0157 (PR 1117), not a fork of it.
- Nimish, 2026-12-07 (decision card): a booking stands as soon as the parent sends it, changeable until the 25th; the office
  checks only payment claims. Folded into ADR 0157 on PR 1117 (commit f215226).
- Nimish, 2026-12-07 12:11 UTC: "all screens are approved". Needs his `loop approve SO-care` on plan/so-care.

## Next
- ADR 0157 agreed and on main (owned by the fee-balances thread), then schema + tickets: rate rows, care_booking(+slot),
  club, club_place, payment_claim, fee_charge kind 'service'.
- Tickets after the fee reminders (8 Dec); no competing for the merge slot.

## Blocked
- Rates settled from Fee Structure 2027-28 PDF: per daily hour a month, under 1.5y 3,000, 1.5-3y 2,200, over 3y 2,000; flat monthly; due 25th; late 100/day. Part-month rule open.
- Club fees (750 / 1,650 / 3,300 seen beside 1,500 and 1,800), whether a club hour inside daycare is charged,
  school UPI and bank details, who runs the office desk.
