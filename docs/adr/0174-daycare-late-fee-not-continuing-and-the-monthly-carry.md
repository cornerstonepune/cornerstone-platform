# 0174 — Daycare: a late fee the office presses, "not continuing", and the carry on the 26th

Date: 2026-12-08
Goal: none yet — the SO-care scoreboard line is checked when the first parents book on live.
Status: ACCEPTED (Nimish, 2026-12-08: "go for all on daycare")
Builds on ADR 0173 (the payment policy) and ADR 0161 (payments clear the oldest charge first). Changes neither.

## Context
The Daycare Policy: "Grace period for Fees payment is till the 3rd. After that, Rs 100/day late fee is charged. After
10th, the Day Care Team will be unable to enlist the child"; "If there is no confirmation, previous month's hours will
be carried forward." ADR 0173 built the carry as a command nobody runs, and left the late fee and the parent's way to
say no open.

## Decision
1. **The late fee is a press, not a timer.** Karthik's desk shows, on an unpaid booking after the 3rd, "Late fee
   Rs <n>"; pressing it charges what is due. The database computes it (`care_late_fee`): days from the 4th to the
   earliest of today, the 10th and the day before the line was fully paid (oldest charge first), at
   `care.late_fee_per_day` a day, less the days already charged for that booking. So at most 7 days (Rs 700) a month;
   pressing twice the same day charges nothing more. Only a line due the day before its month (a whole month) takes a
   late fee; a mid-month start does not. Why a press: a fee a parent disputes is one the office chose to charge, and a
   wrong automatic charge would be on every family's balance at once.
2. **After the 10th, a chip, not a block:** "Not enlisted: unpaid after the 10th". The daycare team's list reads it;
   nothing stops the office from taking the payment and the child back.
3. **Not continuing.** A parent whose child was booked last month and has no booking this month sees, while the window
   is open, that the child keeps last month's hours (the screen never says "carry": the school's words) and a "Not continuing in <Month>" button. It records a cancelled version
   (ADR 0173 allows it), which the carry treats as a reply. The server checks it itself: a month the office already
   booked is refused, and a second press changes nothing.
4. **The carry runs on the 26th at 02:00 IST** (`.github/workflows/care-carry.yml`, over SSH on the engine server, as
   the other live jobs run): `engine fees care-carry <next month> --load`. It books only children with no version at
   all for the month, so a run that repeats does nothing. Run by hand before the 26th it refuses unless a month is
   given on purpose; skipped children turn the run's summary into a warning.
5. **Paid means the same thing on the desk and in the late fee** (review of #1231): the desk reads a line as paid from
   `fee_due_steps` (oldest charge first, a year's payments to that year, credits netted), as `care_late_fee` does. The
   desk counts every recorded payment; the late fee counts a payment from its date, so a line paid on the 7th reads
   "Paid late" beside a 3-day late-fee press. A step is a family's charges due the same day, and it is paid or unpaid
   as a whole: two children's daycare lines due the same eve are paid together or both read "Not paid".
6. **The window must close on or before the 25th** (`care.booking_window.closes_on_day`), because the carry runs on the
   26th; a later close would book children whose parents can still reply.

## Not decided
Late pickup (Rs 100 / Rs 200 after three free a month): nothing records pickup times.
