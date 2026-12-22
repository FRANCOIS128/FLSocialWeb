# Sourced from run.sh after container names have been fixed.
sql() { docker exec -i "$postgres" psql -X -U postgres -d bench -v ON_ERROR_STOP=1 "$@"; }

start_api() {
  local entry=dist/server.js dir=../backend secret
  if [[ "$1" == v1 ]]; then entry=index.js; dir="$run/backend"; fi
  secret=$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')
  (
    cd "$dir"
    exec env -i PATH="$PATH" HOME="$HOME" DATABASE_URL="$DATABASE_URL" \
      ACCESS_TOKEN_SECRET="$secret" PORT=59090 NODE_ENV=test \
      CACHE_ENABLED="$2" REDIS_URL="redis://$redis_endpoint" \
      node "$entry"
  ) > "$run/$1.log" 2>&1 &
  api_pid=$!
  for _ in {1..60}; do
    if ! kill -0 "$api_pid" 2>/dev/null; then break; fi
    if curl --noproxy '*' -fsS http://127.0.0.1:59090/health >/dev/null 2>&1; then return; fi
    sleep 1
  done
  echo "API startup failed. Inspect $run/$1.log locally." >&2
  exit 1
}

stop_api() {
  if [[ -n "$api_pid" ]]; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
    api_pid=
  fi
}

v2_runs() {
  node environment.mjs > "$out/environment.json"
  local migrations=../backend/prisma/migrations
  sql < "$migrations/0002_social/migration.sql"
  sql < social.sql | tee -a "$out/counts.txt"
  sql < plans.sql | sed 's/[[:space:]]*$//' > "$out/optimized-plan.txt"
  start_api optimized false
  node verify.mjs v2
  measure optimized-feed feed
  stop_api

  sql < "$migrations/0003_indexes/migration.sql"
  sql -c "VACUUM ANALYZE"
  sql < plans.sql | sed 's/[[:space:]]*$//' > "$out/indexed-plan.txt"
  start_api indexed false
  node verify.mjs v2
  measure indexed-feed feed
  measure indexed-profile profile
  measure indexed-following following
  measure indexed-comments comments
  stop_api

  start_api cached true
  node probe.mjs > "$out/cache-probe.json"
  node verify.mjs v2
  measure warm-feed feed
  measure warm-profile profile
  measure mixed mixed
  measure create create
  measure like like
  stop_api
}
