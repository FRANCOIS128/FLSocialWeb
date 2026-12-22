#!/usr/bin/env bash
# One isolated run. No external database or API target is accepted.
set -euo pipefail
cd "$(dirname "$0")"
if [[ -n "${DOCKER_HOST:-}" ]] || [[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" != unix://* ]]; then
  echo "Use a local Docker context with DOCKER_HOST unset." >&2
  exit 1
fi
if [[ ! -f ../backend/dist/server.js ]]; then
  echo "Build the v2 backend first (see README)." >&2
  exit 1
fi
node -e 'require("net").createServer().listen(59090, function () { this.close(); })'
mkdir -p .local
run=$(mktemp -d "$PWD/.local/run.XXXXXX")
out="$run/results"
mkdir "$out"
echo "Results: $out"
v1=fe02c46e47fb22d4570a9629670ac7e4b4685fca
git -C .. archive "$v1" backend/index.js backend/src/api backend/src/utils backend/src/lib \
  backend/package.json backend/prisma/schema.prisma backend/pnpm-lock.yaml | tar -x -C "$run"
unset DATABASE_URL REDIS_URL ACCESS_TOKEN_SECRET
(
  cd "$run/backend"
  CI=1 pnpm install --frozen-lockfile --ignore-scripts
  node node_modules/prisma/build/index.js generate
)

postgres=flbench-v1
redis=flbench-redis
pg_id=
redis_id=
api_pid=
source measure.sh
source phases.sh
cleanup() {
  stop_api
  if [[ -n "$redis_id" ]]; then docker stop "$redis_id" >/dev/null || true; fi
  if [[ -n "$pg_id" ]]; then docker stop "$pg_id" >/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
POSTGRES_PASSWORD=$(node -p 'require("node:crypto").randomBytes(24).toString("hex")')
export POSTGRES_PASSWORD
pg_id=$(docker run -d --rm --name "$postgres" -p 127.0.0.1::5432 \
  -e POSTGRES_DB=bench -e POSTGRES_PASSWORD postgres:16-alpine \
  -c shared_preload_libraries=pg_stat_statements)
redis_id=$(docker run -d --rm --name "$redis" -p 127.0.0.1::6379 redis:7.4-alpine)
pg_endpoint=$(docker port "$pg_id" 5432/tcp)
redis_endpoint=$(docker port "$redis_id" 6379/tcp)
[[ "$pg_endpoint" == 127.0.0.1:* && "$redis_endpoint" == 127.0.0.1:* ]]
export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@$pg_endpoint/bench?connection_limit=10"
unset POSTGRES_PASSWORD
for _ in {1..60}; do
  if docker exec "$postgres" pg_isready -h 127.0.0.1 -U postgres -d bench >/dev/null; then break; fi
  sleep 1
done
(
  cd "$run/backend"
  node node_modules/prisma/build/index.js migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script
) | sql
hash=$(cd "$run/backend" && node -p 'require("bcryptjs").hashSync("synthetic-load-only",10)')
sql -v password="$hash" < seed.sql | tee "$out/counts.txt"
start_api v1 false
node preflight.mjs > "$out/baseline-preflight.json"
stop_api
sql < baseline.sql | sed 's/[[:space:]]*$//' > "$out/v1-plan.txt"
start_api v1 false
node verify.mjs v1
measure v1-feed v1
stop_api
v2_runs
node report.mjs "$out" | tee "$out/summary.md"
