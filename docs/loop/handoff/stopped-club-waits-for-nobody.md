# Handoff: stopped-club-waits-for-nobody (23 Dec 2026)

- What: a club with `club.active` false no longer shows under "Waiting for the parent" (Fees › Daycare and clubs › Clubs, Bookings) or as "not booked yet" on Tell parents. The parent's page and Join already refused it.
- Why: Nimish, 23 Dec: "remove skating from the clubs". Skating was switched off on live the same day (6 children had it in December, none had joined or been charged for January).
- To bring a club back: set `club.active` to true; its old places show again.
- Proof: apps/web/tests/u1826-stopped-club.spec.ts.
- PR 1826; screen SO-care (approved drawing, unchanged). Staging's masked copy of live follows at its next refresh.
