# Handoff: staging-signin-clubs (21 Dec 2026)

- Ask: Nimish could not sign in to staging (https://65-2-203-88.sslip.io) as demo.founder@example.test ("That email and
  password do not match a staff member"), and wants to walk the parent daycare + clubs booking there.
- Cause: not the code. The demo staff's password is the repository secret STAGING_PASSWORD as it was at the last reseed
  (18 Dec 05:59 UTC, run 50236363815); deploys since skip the seed. The value he typed is not that one, and nobody can
  read a secret back. Fix: he sets STAGING_PASSWORD to a value he knows, then runs Actions > staging > Run workflow with
  "reseed" ticked (the demo staff's password is written only on a reseed).
- Found: staging had no clubs (nothing seeds `club`), so the parent's Clubs page would be empty. `seed_demo.py` now adds
  three made-up clubs (Art, Chess, Football, with sessions) at the campus most demo children are in (one campus, as a
  parent sees every club of the school). Checked on a local `bin/testdb fresh` + seed: 38 parents see 3 clubs each.
- Daycare: already seeded (6 children, this month and next); January booking is open to parents until 25 Dec.
- Unverified: the reseed on the box itself (Nimish's click).

## Part 2: parent sign-in link sent the browser to localhost:3000 on staging
- Nimish's parent link https://65-2-203-88.sslip.io/login/parent/open?token=… redirected to
  http://localhost:3000/login/parent?view=open. Route handlers built redirects with `new URL(path, request.url)`; behind
  Caddy, `next start` sees its inner address, so request.url is http://localhost:3000. On Vercel it was right.
- Fix: `onSite(path, request)` (lib/site-url.ts) builds on `siteUrl()` (NEXT_PUBLIC_SITE_URL, set on staging, live and
  in the Playwright server), else the request's address. Used by every route-handler redirect (parent link, staff
  password link, stop viewing, fees/receipts WhatsApp fallbacks, joining, timetable backTo). proxy.ts was already right.

## Part 3: Grade 5 children had no birthday (staging and live importer)
- The importer refused a birthday more than 10 years back (core/people.py AGE_YEARS = (1, 10)) and kept it blank, so
  the 11-year-old Grade 5 demo children (Vihaan Gokhale, Yash Sathe) could not book daycare or clubs, and a real
  Grade 5 child of 11 would be refused on live. Nimish (21 Dec 12:31 IST): "get that fix live asap".
- Fix: AGE_YEARS = (1, 17) (the school runs to Grade 10). tests/test_birthday_ages.py: 11 and 16 read, 1990 refused.
  Local: test_people + the hidden enrol-birthday tests + the new file, 23 passed. Seed unchanged (Grade 5 born 11 back).
