# Staging server (ADR 0249)

What: one Lightsail box (Mumbai, 2 GB) running Postgres + engine + website with a made-up school. Every green merge lands
there first (`.github/workflows/staging.yml`); live's migrate and engine deploy start only when that run is green.

- Website: https://<ip-with-dashes>.sslip.io · engine: https://engine.<ip-with-dashes>.sslip.io (the run's summary links it)
- Sign in: demo.founder@example.test (owner), demo.coordinator@, demo.office@, asha.educator@ (G1) … farah.educator@ (K1, N),
  all @example.test, password = the STAGING_PASSWORD repository secret.
- Reseed (wipe the demo school, build it again from main): Actions › staging › Run workflow › tick "reseed".
- Repository secrets it reads: STAGING_HOST (IP; unset = staging skipped, live as before), LIGHTSAIL_SSH_KEY (shared with
  live: the Mumbai default key), STAGING_PASSWORD, ANTHROPIC_API_KEY / GEMINI_API_KEY (optional).
- Never give it WHATSAPP_*, CHATWOOT_*, ALERTS_GMAIL_*, GOOGLE_SERVICE_ACCOUNT_JSON, VAPID_* or SMTP_*:
  packages/engine/tests/test_deploy.py fails if deploy/staging or staging.yml names them.
- On the box (ssh ubuntu@<ip> with the Mumbai key): `cd ~/staging && sudo docker compose -f app/deploy/staging/compose.yml
  --project-directory . -p staging ps|logs engine|logs web`. Server-made secrets (db_password, engine_key, auth_secret)
  live only there. Applied migrations: ~/staging/migrations.applied.
- Live stuck because staging is down? Fix staging, or as a last resort run `deploy engine` and `migrate live` by hand
  (Run workflow): both still work from a dispatch.
