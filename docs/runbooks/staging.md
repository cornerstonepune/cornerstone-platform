# Staging server (ADR 0250)

What: one Lightsail box (Mumbai, 2 GB) running Postgres + engine + website with a made-up school. Every green merge lands
there first (`.github/workflows/staging.yml`); live's migrate and engine deploy start only when that run is green.

- Website: https://<ip-with-dashes>.sslip.io · engine: https://engine.<ip-with-dashes>.sslip.io (the run's summary links it)
- Sign in: demo.founder@example.test (owner), demo.coordinator@, demo.office@, asha.educator@ (G1) … farah.educator@ (K1, N),
  all @example.test, password = the STAGING_PASSWORD repository secret as it was at the last reseed. Changed the secret since? Actions › staging › Run workflow ›
  tick "passwords": every demo sign-in takes the new one, no data is touched, and the run signs in as each seat to prove it.
- Reseed (wipe the demo school, build it again from main): Actions › staging › Run workflow › tick "reseed". Every date is counted
  from that day, so reseed on the morning of a demo. "school" = demo (the made-up school with its story, ADR 0278) or masked.
- The story's people: Meenal Apte = demo.coordinator@, Suresh Pawar = demo.office@, Bina Kulkarni = bina.educator@ (Grade 2, six open
  tickets), and the Sathaye family (Rhea and Nikhil; Meher in G2, Kian in K2) for the parent page: Families › Sathaye › Copy sign-in link.
- The three trial seats (ADR 0289): coordinator1@, coordinator2@, coordinator3@ (Grade 1, 2, 3), each with her class's educator (asha, bina,
  chitra) and a parent family (Limaye, Sathaye, Phadke). The jobs to try are the event "Try the console"; the sample papers to upload are on
  the job and in School setup › Documents. A reseed wipes what they did, so ask before reseeding while they are trying it.
- Repository secrets it reads: STAGING_HOST (IP; unset = staging skipped, live as before), LIGHTSAIL_SSH_KEY (shared with
  live: the Mumbai default key), STAGING_PASSWORD, ANTHROPIC_API_KEY / GEMINI_API_KEY (optional). The speech key is copied from the live server's .env on every deploy (ADR 0289).
- Never give it WHATSAPP_*, CHATWOOT_*, ALERTS_GMAIL_*, GOOGLE_SERVICE_ACCOUNT_JSON, VAPID_* or SMTP_*:
  packages/engine/tests/test_deploy.py fails if deploy/staging or staging.yml names them.
- On the box (ssh ubuntu@<ip> with the Mumbai key): `cd ~/staging && sudo docker compose -f app/deploy/staging/compose.yml
  --project-directory . -p staging ps|logs engine|logs web`. Server-made secrets (db_password, engine_key, auth_secret)
  live only there. Applied migrations: ~/staging/migrations.applied.
- Live stuck because staging is down? Fix staging, or as a last resort run `deploy engine` and `migrate live` by hand
  (Run workflow): both still work from a dispatch.
