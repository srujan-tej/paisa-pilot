#!/usr/bin/env bash
# Spins up a throwaway local PostgreSQL, applies the migrations on top of a stub
# auth schema, and runs the SQL test suite. Requires PostgreSQL ≥ 15 binaries.
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
DATA=$(mktemp -d)
PORT=${PGPORT_TEST:-54329}
RUNAS=""
if [ "$(id -u)" = "0" ]; then
  id pgtest >/dev/null 2>&1 || useradd -M pgtest
  chown pgtest "$DATA"; RUNAS=1
fi
run() { if [ -n "$RUNAS" ]; then su pgtest -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
run "$PGBIN/initdb -D $DATA -U postgres --auth=trust -E UTF8 >/dev/null"
run "$PGBIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp -c listen_addresses=' -l $DATA/log start >/dev/null"
trap 'run "$PGBIN/pg_ctl -D $DATA stop -m fast >/dev/null"; rm -rf "$DATA"' EXIT
sleep 1
PSQL="psql -h /tmp -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -c "create database paisa_test"
$PSQL -d paisa_test -f supabase/tests/auth_stub.sql
for f in supabase/migrations/*.sql; do echo "applying $f"; $PSQL -d paisa_test -f "$f"; done
$PSQL -d paisa_test -f supabase/tests/database.test.sql
echo "All database tests passed."
