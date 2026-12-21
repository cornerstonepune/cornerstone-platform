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
