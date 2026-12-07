# 0157 — School, daycare and after-school are places a child holds, charged to one family account

Date: 2026-12-07
Status: PROPOSED, except the `kind = 'service'` charge (Money, first bullet), which Nimish agreed on 7 Dec 2026 12:05 UTC ("agreed with all") so transport can enter the balance. Amends ADR 0141 item 5 (how the daycare module writes its charge) and ADR 0143/0144 (what a family record and a fee charge can hold).
Goal: none — proposed; a scoreboard line is added when Nimish agrees.

## Context

Nimish, 7 Dec 2026: "there'll be some parents who are just in daycare, some will be school plus daycare, some will be in only school
... we need to be very careful of how we are designing the database ... we can't be building like bandit stuff."

Today daycare and after-school run on Aseem's booking app (Firebase). Karthik (call, 7 Dec 2026): parents fill the form around
the 25th of the month before, pay, and send a screenshot; after the 3rd he downloads the app's sheet and notes beside each child, in
a separate rough sheet, whether the money came. After-school is collected before the month starts. Its monthly export (Google Sheet "Cornerstone'S AS/DC Program",
one tab per month) has one row per child per month per booking period: month status (open, confirmed), period from/to, a weekly
daycare schedule per campus (Neev, Gurukul) as text ("Mon 12:30 PM-5:30 PM, ..."), after-school activities as text
("Chess (5+ yrs) (Mon 3:00 PM-4:00 PM, Fri ...)"), transport yes/no, hours a week, hours in the month, daycare fee, after-school fee,
overall fee, and from some months a hand-typed "Paid". Parents pay outside the app and send a screenshot; a person checks it by hand.

What the current schema does with this, and why it would get messy:

1. `year_programme.daycare` (boolean) and `programme_word.daycare` make daycare a flag on a child's *school* year. A flag cannot hold
   hours, a campus, a month, a change mid-month or a price, and `year_programme.grade_code` is NOT NULL, so a daycare-only child
   cannot have one. The family import sends daycare-only children to `pii.family_exception`; their parents cannot sign in.
2. `fee_charge.plan_id` is NOT NULL and points at `fee_plan`, a school year's rules (bands, instalments, sibling percent).
   `fee_charge.kind` is a closed list (instalment, one_time, late_fee, benefit, reversal). A monthly daycare charge has no instalment
   and no school-year rule; forcing it under a fee plan or into "one_time" would be a lie the balance then repeats.
3. The export's fee for a month is repeated on every period row of that month (one child's three November rows each say the month
   total), so summing rows double counts. Rates are not a single hourly price (about 87 to 105 rupees an hour in the rows read), and month hours count
   every weekday with no holidays. The rate card is not written down anywhere we have.
4. A screenshot is not money. If a claimed payment became a `fee_payment` on sight, the bank tally (ADR 0144) would be tallying claims.

## Decision (proposed)

One rule: **a child holds places; every place charges the one family account; every rupee in is a `fee_payment` matched to the bank.**

### Catalogue (seeded rows, nothing structural in code)
- `service`: the kinds the school sells: `school`, `daycare`, `after_school`, later `transport`. Seeded.
- `care_rate`: the daycare rate card as rows (campus, from date, the rule's inputs and price). Rule shape waits for the school's
  written rate card; the code computes the month's fee from rows, never from a constant.
- `activity`: an after-school activity offered (name, campus, minimum age, weekly sessions as rows of weekday + start + end, monthly
  fee, capacity, from/to dates). Replaces the text "Chess (5+ yrs) (Mon ...)". The existing `activity` table is the curriculum's
  (learning activities); this one is named `club` in the database to keep the two apart. (GLOSSARY: "club" = an after-school activity.)

### Places (what a child is in)
- School stays as it is: `year_programme` + class `enrolment`. Its `daycare` column is no longer read or written by new code; it
  becomes the children file's hint only ("this family uses daycare"), shown to the office when it creates the first daycare booking.
  No column is dropped (additive-only migrations).
- `care_booking`: one child, one campus, one calendar month, paid in advance (the month's charge is due on its 1st; the booking
  window closes on a seeded day, today the 25th), a status (`booked`, `cancelled`) and `version`. A booking **stands as soon as the
  parent sends it** and its charge is written then; the parent may change it until the window closes, each change a new version
  that reverses the old charge and recharges. After the window closes only the office changes it, the same way. (Nimish, 7 Dec 2026
  12:09 UTC, daycare thread: no office confirmation step; the office checks only payment claims.)
- `care_booking_slot`: the booking's weekly pattern for a date range inside the month: weekday, start time, end time, from date,
  to date. A mid-month change is a second date range, not a second booking. Hours = the slots laid over `school_day` for that campus
  (holidays excluded) — computed by the engine and stored on each version with the rate used, so a later rate change
  never rewrites an old month.
- `club_place`: one child in one club from a date to a date (null = until stopped). Charged monthly while open.
- A daycare-only child is a `child` + `family_child` with no `year_programme`. The family import stops sending them to the
  exceptions list: it creates the child and family with no school place. `child.band` for such a child is the daycare group the
  school uses (to confirm: the words "Toddler"/"Daycare").

### Money
- `fee_charge` gains `kind = 'service'` with `service` (daycare, after_school, transport), `service_month` (first of the month) and
  the source row (`care_booking_id` or `club_place_id`). `plan_id` becomes nullable **only** for `kind = 'service'` (a check keeps it
  NOT NULL for every school kind). One booking version = one charge; a superseding version writes a `reversal` of the old
  charge and a new charge, so the ledger stays append-only. This is the one existing table altered (relaxing a NOT NULL under a
  check); hence this ADR.
- `payment_claim`: what a parent says they paid: family, amount, date, UPI/bank reference, the screenshot as a file in a private
  storage bucket (path by id; never in git or a log; it holds names and UPI ids, so the row is in `pii`), status `submitted`,
  `accepted`, `rejected` (with a reason), who decided. Accepting a claim creates the `fee_payment` (route transfer, its reference),
  which the bank tally then matches like any other. A claim never changes a balance by itself.
- One balance per family across school, daycare and clubs. The parent's page groups charges by child and service; the office's
  /fees desk filters by year and service.

### Parent front end
- Who the parent is comes from the family record only (ADR 0145): school-only, daycare-only and both are the same sign-in.
- The home shows each child with the places they hold (class, this month's daycare booking, clubs), one balance, and the actions:
  book or change next month's daycare (until the 25th), join or leave a club, send a payment claim with a screenshot.
- The office accepts or rejects payment claims; a booking is a charge, but no claim is money until the office accepts it.

### Not in this decision
- Transport (ADR 0141 item 11): same pattern later (`service = transport`, a route place), not designed here.
- Online payment: ADR 0141 item 2 stands (no gateway).
- Moving Aseem's app's history in: only open months (from the month of go-live) are loaded; past months stay in the export.

## Why this and not the alternatives
- A `daycare` flag or a "daycare grade": cannot hold hours, campus or mid-month changes; breaks for daycare-only children.
- A second ledger for daycare: two balances, two bank tallies, and a parent paying one transfer for both cannot be matched.
- Charges under a fake "daycare fee plan": every school rule (sibling percent, instalments, cap) would have to be told to skip it.

## Open (needs Nimish or the school)
1. The daycare rate card, written. The November export reads as about Rs 2,000 per 21 hours (Rs 2,200 for two children):
   a rupees-per-hour rate, perhaps by time band (daycare thread, unconfirmed).
2. Club fees: monthly fixed, or per session? Do clubs pause for holidays?
3. Do sibling or pay-in-full benefits apply to daycare or clubs? Proposed: no.
4. Who checks claims (the role that gets the office screens).
5. Is "transport: yes" in the export a separate charge today?
