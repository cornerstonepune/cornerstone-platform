# ADR 0250: A staging server with a made-up school, before live

Status: accepted (Nimish, 17 Dec 2026 09:32 IST, project thread "Set up a staging and demo site": "create a small server ...
the whole demo aspect separately ... So we have like a staging or a demo, and then we have a prod version ... do that ASAP")
Supersedes: his 8 Dec "no budget for a staging site" (project memory demo-site.md)
Goal: none — proved by packages/engine/tests/test_deploy.py::test_staging_takes_only_a_commit_ci_passed_on and the first
green `staging` run
Screens: none

## Context
Every merge went from CI straight to live (migrate live, deploy engine, Vercel). There was nowhere to try a change or demo it
without touching the school's real rows: a demo family made on live (12 Dec) leaked into My day, fee totals and registers,
because nothing in the schema marks demo data. Nimish asked for a separate small server where every new build lands first.

## Decision
1. One Lightsail box in Mumbai (Small, 2 GB, $12/month per AWS's bundle list on 17 Dec 2026), same default SSH key as live's
   engine server. It runs everything: Postgres 17 (its own, never exposed), the engine, the website (`next start`, built on
   the CI runner) and Caddy at https://<ip-with-dashes>.sslip.io (website) and https://engine.<…> (engine). No Supabase or
   Vercel project, no domain. deploy/staging/{compose.yml, Caddyfile, deploy.sh}.
2. Its database is built from this repository alone (`bin/testdb fresh`, as CI's) plus a made-up school
   (deploy/staging/seed_demo.py: 19 families, 38 children, 9 staff, both years' fees, payments, daycare, attendance), through
   the engine's own import commands. Emails @example.test; mobiles 55555xxxxx. Reseed = run `staging` with "reseed".
3. Nothing on staging can reach a parent: the server never gets WHATSAPP_*, CHATWOOT_*, Gmail, Google service-account or
   VAPID keys (the engine already refuses to send without them). The test pins it. It may get ANTHROPIC/GEMINI keys, so its
   AI features spend the same model account as live.
4. Order: CI on main → `staging` (deploys, migrates staging incrementally, smoke: /health, /login, engine /health) →
   `migrate live` and `deploy engine` (their `workflow_run` now names `staging`) → Vercel via the `live database` status as
   before. A red CI fails `staging`, so live never follows a red commit. While the STAGING_HOST secret is unset `staging`
   succeeds without a server, and live goes on as before.
5. Staging's migrations are applied one file at a time with psql, recorded in ~/staging/migrations.applied on the server.

## Rejected
- A second Supabase project + Vercel project: about $10/month more for the database alone (Supabase compute docs) plus a
  second Vercel setup; and staging's job is to try things, not to copy Vercel's serverless limits.
- Demo rows inside live with a flag: no demo flag exists in ~250 count/sum queries (demo-site.md); a leak is silent.
- A manual "go" between staging and live: merges are many a day; a hold would pile them up. Revisit if Nimish wants to
  approve each release himself (`release.require_go` in .loop.json stays as it is).

## Consequences
- Live releases wait for the staging deploy (about 10 minutes more: website build + engine image build on the box).
- A migration that fails on staging stops live from taking it.
- Superseded the same day (Nimish, 06:18 UTC: live held an hour): staging never holds a CI-green commit. The staging job
  has `continue-on-error` when CI was green, so `migrate live` / `deploy engine` still run; the issue below only alerts.
- (First version) A red staging run on a green commit holds live, never quietly (17 Dec, after the first runs held live for ~40 minutes
  unseen): staging.yml opens an issue mentioning Nimish, `staging-held`, with the run and the by-hand release (Run workflow
  on `migrate live`, then `deploy engine`), and closes it at the next green staging run.
- Staging is a demo, not a copy of live's data: a bug that needs live's rows still shows only on live.
