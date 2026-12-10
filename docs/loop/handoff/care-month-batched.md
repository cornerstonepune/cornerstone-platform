# Daycare desk bookings read batched (10 Dec 2026, thread "Fix daycare and clubs page not loading")
- Live, 10 Dec ~13:30 UTC: January 2027 loaded from Nimish's AS/DC sheet (decision card: drop Anaisha + Anjaneya). 29 daycare bookings Rs 1,64,220 + 5 clubs (all Gurukul) / 19 places Rs 29,700, actor 'office: December sheet load'. Refused, still to fix: 7 children without a birthday, Elina 9:10 (15-min steps), Viaan 8:30 (opens 9:00), Trisha's Skating (no birthday).
- With 29 rows, /fees/care?show=bookings took 28 s and failed once: engine `fees.care.month` ran ~4 queries per child (line, fee_due_steps, slots, late fee) on the CPU-bound Micro DB.
- Fix: same rows, one query per kind for the whole month (any(ids) / unnest + lateral). Engine tests care + holdout care/club: 66 passed locally (PG16, bin/testdb fresh).
- After merge: deploy-engine runs on main; re-time the bookings tab on live.
