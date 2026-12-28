# The fees-by-service test no longer goes wrong with the calendar
- Nightly red since 25 Dec 2026 (issue 1840): `u297-fees-by-service.spec.ts` step 2 expected ₹60,000 of school fees to pay now, the parent page showed ₹1,10,000. The page was right.
- Why: a payment clears the oldest charge first, across years (ADR 0161). The test's term fee was dated 9 days before today, and the made-up family's two ₹25,000 seat confirmations are due 15 Dec 2026. From 25 Dec the term fee was the younger, so ₹50,000 went to the seats.
- Fix: the term fee is due on 1 Dec 2026, always before the seats. No figure expected by the test changed, and no page or database function did.
- Live, 28 Dec 2026, read only: for every family, what the parent pages' functions give as due and as balance equals the office's views, by year and service.
