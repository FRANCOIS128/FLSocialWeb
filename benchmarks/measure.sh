# Sourced from run.sh. $api_pid is the process we just started.
collect_usage() {
  while kill -0 "$api_pid" 2>/dev/null; do
    printf '%s node ' "$(date -u +%FT%TZ)"
    ps -p "$api_pid" -o %cpu=,rss=
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' "$postgres" "$redis"
    sleep 1
  done
}

measure() {
  local name=$1 workload=$2 sample_pid status=0
  printf '%s %s\n' "$(date -u +%FT%TZ)" "$name"
  if [[ "$workload" != v1 ]]; then
    curl --noproxy '*' -fsS http://127.0.0.1:59090/metrics > "$out/$name-before.json"
  fi
  # Reset counters in this disposable container only, never database rows.
  sql -c "SELECT pg_stat_statements_reset()" >/dev/null
  collect_usage > "$out/$name-resources.txt" &
  sample_pid=$!
  docker run --rm -u "$(id -u):$(id -g)" \
    --add-host host.docker.internal:host-gateway \
    -v "$PWD/load.js:/bench/load.js:ro" -v "$out:/results" \
    grafana/k6:1.4.2 run --no-usage-report --quiet -e CASE="$workload" \
    --summary-export "/results/$name.json" /bench/load.js || status=$?
  if [[ -s "$out/$name.json" ]]; then node strip-setup.mjs "$out/$name.json"; fi
  kill "$sample_pid" 2>/dev/null || true
  wait "$sample_pid" 2>/dev/null || true
  sql -A -F $'\t' -P footer=off > "$out/$name-sql.tsv" <<'SQL'
SELECT calls, round(total_exec_time::numeric,3) AS total_ms,
       round(mean_exec_time::numeric,3) AS avg_ms, rows,
       regexp_replace(query, '[[:space:]]+', ' ', 'g') AS statement
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
AND query !~ 'pg_stat_statements'
ORDER BY total_exec_time DESC;
SQL
  if [[ "$workload" != v1 ]]; then
    curl --noproxy '*' -fsS http://127.0.0.1:59090/metrics > "$out/$name-after.json"
  fi
  return "$status"
}
