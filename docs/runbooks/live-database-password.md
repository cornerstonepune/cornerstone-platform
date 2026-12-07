# Changing the live database password (or its address)

Incident 2026-12-07: the password was reset in Supabase at 08:15 IST and nothing else was told. The engine and the
website kept the old one and every page failed until 09:55; then the website's copy was re-pasted on the session
pooler's port and every page failed again from 10:35. Merges played no part. Four places hold the password, and
each one uses its own port.

| Where | Name | Port | How to change it |
|---|---|---|---|
| Vercel, the console project, Production | `DATABASE_URL` | **6543** (transaction pooler) | Settings → Environment Variables → edit → then **Redeploy**. The build stops (check-live-env) if the port is not 6543 or the password does not log in, and the old deployment keeps serving. |
| Engine server (Lightsail, Mumbai) | `DATABASE_URL` in `~/assessment-engine/.env` | keep the port it has (5432, session pooler) | Change only the password, then recreate the engine: `cd ~/assessment-engine/deploy && sudo ENGINE_HOST=… HOME=/home/ubuntu PACKS_AS_RECORDED=… docker compose -f compose.server.yml up -d --no-deps --no-build --force-recreate engine` (the values deploy-engine.yml uses). |
| GitHub secret | `LIVE_DATABASE_URL` | 5432 | `gh secret set LIVE_DATABASE_URL -R cornerstonepune/cornerstone-platform`. migrate.yml and deploy-engine.yml read it. |
| Nimish's Mac, repo root | `DATABASE_URL` in `.env` | 5432 | Edit by hand. `deploy/go-live.sh` copies it to the server, so a stale one brings the outage back. |

Rules
- Change all four in one sitting, website last, and watch `https://console.cornerstoneschool.in/health` turn 200.
- Use a password of letters and digits only. If it holds `%` or `!`, write them `%25` and `%21` inside every URL.
- Wrong passwords repeated from one address make Supabase's pooler block that address for minutes ("too many
  authentication failures"). Fix the source; the block lifts by itself once the failures stop.
- The session pooler (5432) allows 15 connections in total. Only long-lived clients (engine, migrations, scripts) use
  it; the website never does.
- `/health` answers 200 when the website can read the database and 503 when it cannot; watch-live.yml checks it. GitHub
  runs scheduled workflows late or not at all under load, so an outside monitor (any free uptime checker) on `/health`
  every 5 minutes is the alarm that can be trusted.
