# 0159 — Daycare is a flat monthly fee per daily hour by age; a booking stands when sent

Date: 2026-12-07
Status: ACCEPTED (Nimish, 7 Dec 2026, care thread: the rates, the flat rule, the window, office-edited rows, the payment
details and the claim rule below). Amends ADR 0157: replaces its "hours = the slots laid over `school_day` (holidays
excluded)" and its "the rate card waits"; keeps everything else in it.
Goal: none yet — the scoreboard line is added with ticket 1's slice (`SO-care`).

## Context
ADR 0157 left the daycare rate card open. The school's "Cornerstone Gurukul Fee Structure AY 2027-28" (existing
students, "Day care" box) answers it: a monthly fee per daily hour, by the child's age — under 1.5 years Rs 3,000;
1.5 to 3 years Rs 2,200; over 3 years Rs 2,000 — "charged per hour, for the number of daily hours you choose for the
whole month", payable by the 25th of the previous month, late payment Rs 100 a day. The old booking app already charges
exactly these (its Rs 2,000 and Rs 2,200 children). The Fee Tracker's "Fee Schedules" card (2,500 / 2,000 / 1,750) is
stale and is not used.

## Decision
1. **Rates** are `care_rate` rows: age in whole months from / up to, rupees a month per daily hour, effective from a
   month. Seeded from the PDF, effective from 1 Dec 2026 (Dec 2026 bookings for Jan 2027 on). The office edits them.
2. **A month's fee** = (the booking's weekly hours / 5) x the rate row for the child's age band, the age read on the 1st
   of the month; rounded to the rupee once. Holidays do not change it. Each booking version stores its hours a day, the
   rate row used, the rupees and the fee, so a later rate never rewrites an earlier month.
   Riya, over 3, 18 h a week: 3.6 x 2,000 = Rs 7,200. Kabir, 1 year 11 months, 8.5 h a day: 8.5 x 2,200 = Rs 18,700.
3. **A booking stands when the parent sends it** (`care_booking`: status `booked` / `cancelled`, version, supersedes;
   ADR 0157). The parent may change or cancel it until the window closes (a setting: opens on the 1st, closes on the
   25th of the month before); each change is a new version, the live charge reversed and the new fee charged. After
   that only the office changes it, the same way. The charge is due on the window's close (the 25th).
4. **Rates, clubs and windows are rows the office edits** on the portal (Nimish: "Karthik can do it"): `care_rate`,
   `club` + `club_session`, and the config rows `care.booking_window`, `care.late_fee_per_day`.
5. **Where to pay** is the config row `fees.pay_to` (seeded, not code): UPI creducationtechnologies@icici; net banking
   Creducation Technologies Pvt Ltd, a/c 098505005611, IFSC ICIC0000985.
6. **A payment claim never moves a balance** (`pii.payment_claim`). The office's Accept writes one `fee_payment` (route
   transfer, the claim's reference, the amount that reached the bank) and links it; Reject needs a reason the parent
   reads. A claim is decided once and never deleted. There is **no allocation** of a payment to charges today:
   `fee_payment` has no charge column and the balance is the family's (`fee_account`: charges minus payments). The
   parent's "due now" (`pii.parent_account`) already counts payments against charges by due date, which reads as
   "the oldest charge first"; a per-line "Paid" on the parent's page is worked out the same way, never stored.
7. **One rule, in the database**: `care_book` (fee + version + reversal), `pii.parent_book_care` (own child, inside the
   window), `pii.parent_claim_payment` and `payment_claim_decide`, as `fee_correct_charge` is (ADR 0158): the web, the
   office desk and the engine call the same functions, so they cannot differ. Migration `20270303090000_care_and_clubs`.
8. A service line says what it is for: `fee_charge.care_booking_id` / `club_place_id` / `service_month` (nullable,
   with checks; `fee_charge` stays append-only). A daycare line needs its booking; a club line its place.
9. **`fee_charge.plan_id` stays NOT NULL for service lines too** (amends ADR 0157 "Money", which made it nullable
   only for `kind = 'service'`; ADR 0158 / migration `20270301110000_fee_copied_year` kept it NOT NULL). A service line
   takes the school-year plan that covers its `service_month` (a 2026-27 `copied` plan covers June 2026 to May 2027);
   `care_book` refuses a month no plan covers. So the reversal rule (same family, same plan, exact opposite) holds for
   service lines unchanged. A daycare line is changed only through its booking (`care_book`): `fee_correct_charge`
   cannot re-charge it, because the new line would carry no booking and the daycare-source check refuses it.

## Why
- A flat monthly fee is the school's own published rule; laying hours over school days would charge a different number
  every month and differ from the fee structure parents read.
- Rules in SQL functions: three doors (parent page, office desk, engine) and one ledger; one function is the only way
  they stay the same.

## Open (not decided here)
1. Part months: a child who starts mid-month (the old app pro-rated by hours). Until decided, `care_book` refuses a
   range that does not cover the whole month.
2. Club fees: most Rs 1,500 a month, Chess Rs 1,800; Rs 750 / 1,650 / 3,300 also seen (part months or discounts?).
   Clubs are not charged until this is answered.
3. Whether a club hour inside a daycare day is charged as daycare (the drawing assumes not).
4. Who runs the office desk (/fees/care): Karthik only?
5. The age band is read on the 1st of the month (proposed and built). A child of exactly 18 months on the 1st pays the
   1.5–3 rate; of exactly 36 months, the over-3 rate. Needs the school's yes.
6. The late fee (Rs 100 a day) is a setting; nothing charges it yet.
7. Decided (7 Dec 2026): a daycare-only child has **no band** (`child.band` null; the column's NOT NULL is relaxed, its
   foreign key to `grade` stays). Filing them under Playgroup would put them on Playgroup's lists and fee rules. Pages
   that list all children show "Daycare" where the band is null.
