# 0173 — Daycare follows the school's payment policy: 10-day slabs, 5% full day, carry forward, due on the last day

Date: 2026-12-08
Goal: none yet — the SO-care scoreboard line is checked when the first parents book on live.
Status: ACCEPTED (Nimish, 2026-12-08: the Daycare Policy one-pager, and card "Use the policy's 10-day slabs")
Amends ADR 0159 items 2, 3 and 10. Everything else in ADR 0159 stands.

## Context
On 8 Dec Nimish sent the school's "Daycare Process & Payment Policy — At a Glance" (effective 1 July; holiday list for
2026-27), the rules parents have already signed. Rates, hours times rate, Mon–Fri 9 to 6, no refund for holidays or
absence, and the confirm-by-the-25th window match what is built. Four rules did not.

## Decision
1. **10-day slabs** (replaces ADR 0159 item 10). A month is three slabs: days 1–10, 11–20, 21 to the end. A booking
   version may start part-way (`from_on`, one date inside the month). From that date's slab to the month's end the new
   week costs its monthly fee / 3 a slab; the slabs before it keep what the previous live version charged for them, or
   nothing for a first booking. The per-slab amounts are kept unrounded on the version; the fee is their sum, rounded to
   the rupee once. A child joining on the 12th pays two slabs (the policy's "20 days"); a change from the 22nd keeps the
   old week for slabs 1–2 and charges the new week for slab 3. Policy: "We bill in 10-day slabs for the remaining
   month"; "the fee changes are in slabs of 10 days". The policy's "+ full fees for the next month" is the next
   month's own booking (item 4 books it if nobody replies).
2. **Full day, 5% off.** A week that is one range from opening to closing on every weekday (9:00 to 18:00 today, the
   booking window's times) costs 5% less; the percent is a config row, `care.full_day_discount`. Policy: "If someone
   opts for full day plans, i.e. from 9 am to 6 pm, then they can avail a discount for 5%."
3. **Due on the last day of the month before** (amends ADR 0159 item 3, "due on the window's close"). Policy: "pay the
   day care fees between 25th & the last day of the previous month"; grace till the 3rd. A line that starts part-way
   through a month (a mid-month join or change) is due on its start date; a change never makes money already due later: its line is due on the earlier of the old line's due date and its start date.
4. **No reply means the same hours** (new). Policy: "If there is no confirmation, previous month's hours will be
   carried forward." `care_carry(tenant, month, actor)` books, as the office, every active child with a live booking
   last month and no version at all this month: same campus, same week, from the 1st. A cancellation is a reply and is
   never carried. `engine fees care-carry <month> --load` runs it; without `--load` it is a dry run. When it runs on
   live (after the window closes on the 25th) is Nimish's to schedule; nothing runs it by itself yet.
5. **One rule, in the database** still (ADR 0159 item 7): the parent's page, the office's desk and the engine call the
   same `care_book`; pages only show what it charged.

## Not decided here (asked or proposed to Nimish, 8 Dec)
- The late fee (Rs 100 a day after the 3rd) and "not enlisted after the 10th": proposed as a flag with a one-press
  charge on the office's desk, not an automatic charge.
- Late pickup (Rs 100 / Rs 200 after three free a month): needs pickup times, which nothing records.
- An early end inside a month stays refused (ADR 0159 item 8).
