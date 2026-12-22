#!/usr/bin/env bash
# Build only. The build and runtime use the very same PostgreSQL binaries.
set -euo pipefail
umask 077
work=$(mktemp -d /tmp/flsocial-build.XXXXXXXX)
export HOME="$work" PGDATA="$work/db" PGHOST="$work" PGUSER=flsocial
export DATABASE_URL="postgresql://flsocial@localhost/flsocial_local?host=$work&connection_limit=5"
# The private directory is accessible only to the container user. Never open a TCP socket.
initdb --no-locale -E UTF8 -U "$PGUSER" --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -o "-k $work -c listen_addresses='' -c shared_buffers=12MB" -w start
trap 'pg_ctl -m fast -w stop' EXIT
createdb flsocial_local
node node_modules/prisma/build/index.js migrate deploy
node dist/seed.js
psql -XAt -d flsocial_local -c "SELECT CURRENT_TIMESTAMP AT TIME ZONE 'UTC'" > "$work/seed-time"
pg_ctl -m fast -w stop
trap - EXIT
# Archive only the cleanly stopped synthetic cluster, never the build environment.
tar -C "$work" -cf - db seed-time | gzip -1 > /tmp/demo-db.tar.gz
