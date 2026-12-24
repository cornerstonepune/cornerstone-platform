# Handoff: each fee year shown on its own, for parents and the office (24 Dec 2026)

- Asked by Nimish after Mishka's family: the office's Fees page opened on 2026-27 and read "Paid in full"; the parent's page asked for ₹25,000
  (2027-28 seat confirmation). Both were right. No money rule and no stored figure changed.
- Parent Home, Fees and the pay link: one block a year (`app/parent/year-fees.tsx`), green when paid, red when some is due now, plain when
  nothing is due yet, amber while the office checks a payment. The bar that added two years together is gone from Home.
- Office Fees list: a family clear for the year on screen but late in another reads "2026-27 paid", and Next due names the other year's
  amount. A tile, "Past due for 2027-28", says how many families and how much, and opens them. "Paid in full" now means no year is late.
- Tests: `u296` (nightly; the core budget is full).
- Live 24 Dec, seen on Mishka's family (office list and parent Home). After it: the "2026-27 paid" chip wraps inside its cell when the menu is open.
