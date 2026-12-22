#!/usr/bin/env bash
# The staging server's demo database, built on a CI runner (ADR 0250): every migration, the seed, the question bank and
# the library (`bin/testdb fresh`, as CI's test database), then the made-up school (seed_demo.py). Writes <dir>/db.dump
# and <dir>/roles.sql for deploy/staging/deploy.sh to restore.
#   STAGING_PASSWORD=… deploy/staging/build-seed.sh postgresql://postgres:postgres@127.0.0.1:5432/postgres <dir>
set -euo pipefail
# the runner's own pg_dump is 16 and refuses a 17 server ("server version mismatch", staging runs of 17 Dec): use 17's
[ -d /usr/lib/postgresql/17/bin ] && PATH="/usr/lib/postgresql/17/bin:$PATH"
url="$1" dir="$2"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$dir"
"$REPO/bin/testdb" fresh "$url"
# the sample papers (seed_trial.py) are printed through Chromium, as every paper is (assess/render.py)
(cd "$REPO/packages/engine" && uv run playwright install --with-deps chromium >/dev/null)
(cd "$REPO/packages/engine" && DATABASE_URL="$url" uv run python "$REPO/deploy/staging/seed_demo.py")
# every role but the superuser that restores them (a role the server already has is left as it is), as testdb's cache does
pg_dumpall --dbname="$url" --roles-only --no-role-passwords | grep -vE '^(CREATE|ALTER) ROLE postgres( |;)' |
  sed -E 's/^CREATE ROLE ([^;]+);$/DO $$ BEGIN CREATE ROLE \1; EXCEPTION WHEN duplicate_object THEN NULL; END $$;/' >"$dir/roles.sql"
pg_dump --format=custom --file="$dir/db.dump" "$url"
echo "demo database: $(du -h "$dir/db.dump" | cut -f1)"
