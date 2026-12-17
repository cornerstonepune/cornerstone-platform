# 0256 — Live health: a one-minute pulse from the engine, read on School setup › Live health

Date: 2026-12-17. Status: accepted (stability thread; page waits for Nimish's `loop approve`).
Goal: none — proved by packages/engine/tests/test_pulse.py

## Why
Educators said pages "sometimes don't load". Nothing on our side could say when, how slow or why:
- `watch-live.yml` is scheduled every 10 minutes, but GitHub ran it about every 6 hours (9–17 Dec).
- Its issue (557) stayed open from 10 Nov on one always-true line. Later problems only edited it, so nobody was told.
- Supabase's CPU and IO graphs need a dashboard login; Vercel's request logs need the team's dashboard.

## Decision
- The serving engine takes a sample every 60 s (`engine/checks/pulse.py`, a thread beside the ticket ticker). Each sample has:
  - the website's `/health` time and status, asked from the engine box: the database through the website's own pooler, the road every page takes
  - the time to count `staff`
  - connections, active, idle-in-transaction, lock waits, the longest running statement, engine jobs running
  - the p50/p95 of the engine's own answers that minute
- Samples are JSON lines, one file per UTC day under the engine's data folder, kept 15 days. There is no table, so the live schema does not change.
- `GET /health/pulse?hours=&minutes=` folds them into slots. School setup › Live health (`/setup/health`, right `roles` = owners) shows:
  - hour-by-hour uptime and p50/p95 times
  - the pages that could not load (`web_error`)
  - the costliest database statements (`pg_stat_statements`)
- Alerts: `watch-live.yml` now comments (which notifies) on a new kind of problem. Minute-level alerts belong to an outside monitor on `/health`; that needs an account, which is Nimish's step.

## Not chosen
- A `health_sample` table: a live schema change, and 1,440 rows a day of writes on a Micro database that is already the bottleneck.
- A paid APM: costs money, and the page answers the question.
- The Supabase Metrics API for CPU and IO: needs a secret key that only Nimish can make. It can be added later as a second source.
