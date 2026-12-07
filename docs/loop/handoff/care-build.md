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

## Next
1. PR 1126 merges; rebase `plan/care-build` on main; resolve table-budget.json, data_register.json, rules.json and
   test_roles.py (take both sides; regenerate rules.json with `bin/engine live rules --write` on a fresh database;
   recount the budget — PRs 1129 and 1132 also add migrations).
2. Nimish merges this plan PR; then seeds `plan/t1134` … `plan/t1137` (skeleton + visible tests) are cut from main.
3. Decide the screenshot store (#1136): proposed private Supabase Storage bucket `payment-claims`, object = uuid.

## Blocked
- CI on this branch cannot build the database until 20270301110000 (PR 1126) is on main: this migration uses
  fee_charge.kind 'service' and fee_charge.service from it. Not copied here on purpose.
- Open (ADR 0159): part months (refused by care_book until decided), club fees, club hour inside daycare, who runs
  the desk, the age band read on the 1st, the late fee (a setting nothing charges), child.band for a daycare-only child.

## Unverified
- Run on Postgres 16 locally, not CI's 17. Not run: the web, the full nightly suite. Core run locally: the only
  failures are bank/level data a schema-only database lacks, plus two that pass once PR 1126's own register and
  test_roles lines merge (fee_check, fee_correct_charge).
