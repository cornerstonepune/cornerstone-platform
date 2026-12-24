# Handoff: the made-up school has families on the bus (24 Dec 2026)

- The everyday-jobs check (ADR 0294, "walk as everyone") could not do the job #1834 added, "see which families still owe for transport or daycare": 37 of 38
  founder jobs, in #1834's own run too, where it only warns. Fees shows its Transport and Daycare tags once a year charges for two things, and the made-up
  school charged this year for daycare alone. Live charges for all four, so staff never met this.
- `deploy/staging/seed_demo.py` adds one bus route, four children on it and this month's charge, through `transport_place_set` and `transport_charge`,
  the office's own way in. It reaches the staging school only at its next reseed; nothing reseeds it here.
