# Handoff: SO-care plan seed (daycare booking, payment claims, clubs)

Date: 2026-12-07. Branch `plan/care-build` (from main, with `plan/so-care` merged in for the approved drawing). Plan only:
an ADR, one migration, hidden money tests, tickets. Nothing on live; no secret touched.

## Done
- ADR 0159 (amends 0157): daycare is a flat monthly fee per daily hour by age (Fee Structure 2027-28: under 1.5 y
  Rs 3,000, 1.5–3 y Rs 2,200, over 3 y Rs 2,000), (weekly hours / 5) x rate, age read on the 1st, rounded once;
  a booking stands when sent; window closes on the 25th; rates/clubs/window are office-edited rows; payment details
  are a config row; a claim never moves a balance, Accept writes one fee_payment.
- Migration `20270303090000_care_and_clubs.sql` (needs `20270301110000_fee_copied_year.sql`, PR 1126, first):
  care_rate, care_booking, care_booking_slot, club, club_session, club_place, pii.payment_claim; fee_charge +
  care_booking_id / club_place_id / service_month with checks; functions care_book, pii.parent_book_care,
  pii.parent_claim_payment, payment_claim_decide; config rows care.booking_window, care.late_fee_per_day, fees.pay_to;
  rates seeded. Applied twice on a fresh database: no error.
- Hidden tests `packages/engine/tests/holdout/test_care_money_hidden.py`: 11 red before the migration (no such
  table/function), 11 green after (local Postgres 16, main + 20270301110000 + this migration).
- GLOSSARY: place, club, hours a day, booking window, payment claim. Data register: entry `care`, claims under `fees`.
  table-budget.json 123 tables / 158 functions (main + PR 1126 + this). rules.json regenerated. test_roles: the
  website's new writes and calls listed.
- Tickets: #1134 engine (month list + live checks), #1135 parent booking, #1136 parent pay + screenshot,
  #1137 office /fees/care, #1138 clubs (blocked on club fees).

- 7 Dec, after PR 1126 reached main (e80e031): `origin/main` merged into `plan/care-build` (no rebase).
  Conflicts resolved by taking both sides: table-budget.json 123 / 158 with both raised_by lines (fee_check, care);
  data_register `fees` lists fee_check and pii.payment_claim; test_roles lists fee_correct_charge and the care calls;
  rules.json regenerated on a fresh database (`bin/engine live rules --write`): no change from the merge.
- ADR 0159 item 9: `fee_charge.plan_id` stays NOT NULL for service lines (amends 0157's "nullable only for service");
  a service line takes the plan covering its service_month; the reversal trigger (same family, plan, exact opposite)
  holds unchanged. A daycare line is changed only through `care_book`: `fee_correct_charge` on one is refused by the
  daycare-source check (fails closed).
- Local (Postgres 16, `bin/testdb fresh`): holdout care 11/11, all holdout + seed tests + test_roles 466 passed, core
  263 passed / 1 skipped, fee + access tests 67 passed, ruff clean, migration order 4 passed, bin/check 75 passed.

## Next
1. CI green on this PR, then Nimish merges it; then seeds `plan/t1134` … `plan/t1137` (skeleton + visible tests).
2. Decide the screenshot store (#1136): proposed private Supabase Storage bucket `payment-claims`, object = uuid.
3. Ticket #1137 (office desk): a daycare line's correction goes through care_book, not fee_correct_charge; the desk
   should hide "correct" on lines with a care_booking_id (or fee_correct_charge should refuse them by name).

## Blocked
- Nothing blocks the build now that 20270301110000 is on main.
- Open (ADR 0159): part months (refused by care_book until decided), club fees, club hour inside daycare, who runs
  the desk, the age band read on the 1st, the late fee (a setting nothing charges), child.band for a daycare-only child.

## Unverified
- Run on Postgres 16 locally, not CI's 17 (CI result recorded on the PR). Not run: the web, the full nightly suite.
