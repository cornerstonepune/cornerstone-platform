#!/usr/bin/env bash
# Runs ON the staging server, as root, from ~ubuntu/staging (ADR 0250). .github/workflows/staging.yml has already put the
# commit's code (with its built website) in ./app.new and, on a reseed, the demo database in ./seed/{roles.sql,db.dump}.
#   SITE_HOST=<ip-with-dashes>.sslip.io bash app.new/deploy/staging/deploy.sh [reseed|keep] [demo|masked]
# The server holds two schools side by side, each its own database (ADR 0278): `demo` (the made-up school with its story) and
# `postgres` (the masked copy of live). The second word says which one the site shows from now on; without it, the one it
# showed last. A reseed rebuilds that one only, and never touches the other.
# Order: the database first, then the engine and the website on the new code. Fails loudly; the old code keeps serving
# until the new engine has been built.
set -euo pipefail
cd "$(dirname "$0")/../../.."   # ~/staging
: "${SITE_HOST:?SITE_HOST (the server address as <ip-with-dashes>.sslip.io) is not set}"
export SITE_HOST
say() { printf '\n==> %s\n' "$*"; }

# First run: the server's own secrets, made here and never anywhere else (no repository secret holds them)
for f in db_password engine_key auth_secret; do
  [ -s "$f" ] || { openssl rand -hex 24 > "$f"; chmod 600 "$f"; }
done
mkdir -p data assessments seed
case "${2:-}" in
  demo) echo demo > school_db ;;
  masked) echo postgres > school_db ;;
  "") [ -s school_db ] || echo postgres > school_db ;;
  *) echo "the school is demo or masked, not $2" >&2; exit 1 ;;
esac
DB=$(cat school_db)
# which migrations each school has had
applied=migrations.applied
[ "$DB" = postgres ] || applied="migrations.applied.$DB"
# The website speaks TLS to any database not on its own host (apps/web/lib/db.ts), as to live's: the box's Postgres gets a
# certificate of its own, made once (owned by the image's postgres user, 999, as Postgres insists for the key)
if [ ! -s db_tls/server.key ]; then
  mkdir -p db_tls
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=db" -keyout db_tls/server.key -out db_tls/server.crt 2>/dev/null
  chown 999:999 db_tls/server.key db_tls/server.crt && chmod 600 db_tls/server.key
fi

say "the new code"
rm -rf app.old
[ -d app ] && mv app app.old
mv app.new app
dc() { docker compose -f app/deploy/staging/compose.yml --project-directory . -p staging "$@"; }

# The two .env files, written whole every deploy from the server's secrets; the model and speech keys arrive on stdin's files.
key=$(cat engine_key)
{
  echo "DATABASE_URL=postgresql://app_engine:$(cat db_password)@db:5432/$DB"
  echo "ENGINE_KEY=$key"
  echo "TENANT_SLUG=cornerstone-pune"
  echo "STAGING=1"
  [ -s anthropic_key ] && echo "ANTHROPIC_API_KEY=$(cat anthropic_key)"
  [ -s gemini_key ] && echo "GEMINI_API_KEY=$(cat gemini_key)"
  [ -s sarvam_key ] && echo "SARVAM_API_KEY=$(cat sarvam_key)"
} > engine.env
{
  echo "DATABASE_URL=postgresql://app_web:$(cat db_password)@db:5432/$DB"
  echo "ENGINE_URL=https://engine.$SITE_HOST"
  echo "ENGINE_KEY=$key"
  echo "AUTH_SECRET=$(cat auth_secret)"
  echo "NEXT_PUBLIC_SITE_URL=https://$SITE_HOST"
  echo "TENANT_SLUG=cornerstone-pune"
  echo "DB_POOL_MAX=5"
  echo "PRACTICE_SITE=1"  # reports written here join the live list (bin/sync-reports, ADR 0290)
} > web.env
chmod 600 engine.env web.env

say "the database"
dc up -d db
for _ in $(seq 60); do dc exec -T db pg_isready -U postgres -q && break; sleep 2; done
psql() { dc exec -T db psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q "$@"; }
has=$(dc exec -T db psql -U postgres -d template1 -tAc "select 1 from pg_database where datname = '$DB'" | tr -d '[:space:]')
seeded=no
[ "$has" != 1 ] || seeded=$(psql -tAc "select to_regclass('public.tenant') is not null" | tr -d '[:space:]')
if [ "${1:-}" = reseed ] || [ "$seeded" != t ]; then
  [ -s seed/db.dump ] || { echo "the database is empty and no demo dump came with this deploy: run staging with reseed" >&2; exit 1; }
  say "the school, built again in the database $DB (the other school is left as it is)"
  dc stop engine web 2>/dev/null || true
  dc exec -T db psql -U postgres -d template1 -v ON_ERROR_STOP=1 -q \
    -c "drop database if exists $DB with (force)" -c "create database $DB"
  dc exec -T db psql -U postgres -d "$DB" -q -f - < seed/roles.sql >/dev/null
  dc exec -T db pg_restore -U postgres -d "$DB" --exit-on-error < seed/db.dump
  # the dump's logins carry CI's passwords; the server's own replace them
  psql -c "alter role app_web password '$(cat db_password)'" -c "alter role app_engine password '$(cat db_password)'"
  # the masked copy of live (ADR 0276) is at main's migrations when it was made: the ones it has not had since, recorded as
  # `supabase db push` records them (the made-up school has them all, and adds nothing here)
  if [ "$(psql -tAc "select to_regclass('supabase_migrations.schema_migrations') is not null" | tr -d '[:space:]')" = t ]; then
    had=$(psql -tAc "select version from supabase_migrations.schema_migrations")
    for f in app/supabase/migrations/*.sql; do
      v=$(basename "$f" | cut -d_ -f1)
      echo "$had" | grep -qx "$v" && continue
      echo "  $(basename "$f")"
      psql -f - < "$f" >/dev/null
      psql -c "insert into supabase_migrations.schema_migrations (version) values ('$v')"
    done
  fi
  # the masked copy's demo.founder has a throwaway password; Nimish's, hashed on the runner (staging.yml), replaces it
  if [ -s seed/demo_founder.hash ]; then
    psql -c "update pii.staff set password_hash = '$(cat seed/demo_founder.hash)', password_set_at = now() where email = 'demo.founder@example.test'"
    rm -f seed/demo_founder.hash
  fi
  psql -c "vacuum analyze"
  ls app/supabase/migrations/*.sql | xargs -n1 basename > "$applied"
  rm -f seed/db.dump seed/roles.sql
else
  say "the migrations staging has not had"
  touch "$applied"
  n=0
  for f in app/supabase/migrations/*.sql; do
    b=$(basename "$f")
    grep -qxF "$b" "$applied" && continue
    echo "  $b"
    psql -f - < "$f" >/dev/null
    echo "$b" >> "$applied"
    n=$((n + 1))
  done
  echo "applied $n"
fi

say "the engine and the website"
dc build engine
# recreated every deploy: their folders (./app) are new ones, and a container keeps the folder it started with
dc up -d --remove-orphans --force-recreate engine web
dc up -d caddy
for _ in $(seq 90); do
  dc exec -T engine python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')" 2>/dev/null && break
  sleep 2
done
dc exec -T engine engine load --settings >/dev/null
echo "$(cd app && cat .commit 2>/dev/null)" > commit
rm -rf app.old
docker image prune -f >/dev/null
echo "staging runs $(cat commit) at https://$SITE_HOST, showing the school in the database $DB"
