#!/usr/bin/env bash
# Boot an isolated, disposable demo. Never attach this image to a persistent data store.
set -euo pipefail
umask 077
work=$(mktemp -d /tmp/flsocial.XXXXXXXX)
export HOME="$work" PORT="${PORT:-7860}" NODE_ENV=development
# The normal production configuration requires external HTTPS object storage.
# This image uses the local-only seed and bucket bootstrap, with fresh keys for each start.
origin=${DEMO_ORIGIN:-${RENDER_EXTERNAL_URL:-${SPACE_HOST:+https://$SPACE_HOST}}}
case "$origin" in
  '') export CORS_ORIGIN="http://127.0.0.1:$PORT,http://localhost:$PORT" COOKIE_CROSS_SITE=false TRUST_PROXY_HOPS=0 ;;
  *,*) echo 'Set one HTTPS demo origin' >&2; exit 1 ;;
  https://*) export CORS_ORIGIN="$origin" COOKIE_CROSS_SITE=true TRUST_PROXY_HOPS=1 ;;
  *) echo 'DEMO_ORIGIN must be an HTTPS origin without a trailing slash' >&2; exit 1 ;;
esac

children=()
stop() {
  trap - EXIT TERM INT
  if [[ -n "${api:-}" ]]; then
    kill -TERM "$api" 2>/dev/null || true
    wait "$api" || true
  fi
  for pid in "${children[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  wait
}
trap stop EXIT
trap 'exit 0' TERM INT

export PGDATA="$work/db" PGHOST=127.0.0.1 PGUSER=flsocial PGPORT=5432
PGPASSWORD=$(openssl rand -hex 24)
export PGPASSWORD
initdb --no-locale -E UTF8 -U "$PGUSER" --auth-local=trust --auth-host=scram-sha-256 \
  --pwfile=<(printf '%s\n' "$PGPASSWORD") >/dev/null
postgres -k "$work" -h "$PGHOST" -p "$PGPORT" -c shared_buffers=12MB -c work_mem=1MB \
  -c max_connections=16 -c max_parallel_workers=0 -c jit=off &
children+=("$!")
for i in {1..100}; do
  if pg_isready -q -d postgres; then break; fi
  sleep 0.1
done
createdb flsocial_local
export DATABASE_URL="postgresql://$PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/flsocial_local?connection_limit=5"
unset PGPASSWORD
export REDIS_URL=redis://127.0.0.1:6379/0 CACHE_ENABLED=true
export S3_ENDPOINT=http://127.0.0.1:9000 S3_REGION=us-east-1 S3_BUCKET=flsocial-demo
ACCESS_TOKEN_SECRET=$(openssl rand -hex 48)
S3_ACCESS_KEY=$(openssl rand -hex 10)
S3_SECRET_KEY=$(openssl rand -hex 32)
export ACCESS_TOKEN_SECRET S3_ACCESS_KEY S3_SECRET_KEY

node node_modules/prisma/build/index.js migrate deploy
node dist/seed.js
redis-server --bind 127.0.0.1 --protected-mode yes --dir "$work" --save '' --appendonly no \
  --maxmemory 32mb --maxmemory-policy noeviction &
children+=("$!")
MINIO_ROOT_USER="$S3_ACCESS_KEY" MINIO_ROOT_PASSWORD="$S3_SECRET_KEY" \
  MINIO_BROWSER=off MINIO_UPDATE=off GOMAXPROCS=2 GOMEMLIMIT=96MiB \
  minio server --quiet --address 127.0.0.1:9000 --console-address 127.0.0.1:9001 "$work/objects" &
children+=("$!")
node --max-old-space-size=128 server.mjs &
api=$!
# A partially running stack is unsafe to serve. Let the platform restart the whole demo.
wait -n
exit 1
