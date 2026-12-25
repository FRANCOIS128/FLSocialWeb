#!/usr/bin/env bash
# Own both processes. Fail closed if a different API or Vite server is already listening.
set -euo pipefail
cd "$(dirname "$0")/.."
for port in 9090 5178; do
  node -e 'require("node:net").createServer().listen(+process.argv[1],function(){this.close()})' "$port"
done
node scripts/local.mjs e2e-db
node scripts/local.mjs seed
node scripts/local.mjs server &
api=$!
node scripts/local.mjs worker &
worker=$!
cleanup(){
  kill "$worker" "$api" 2>/dev/null || true
  wait "$worker" "$api" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 1' INT TERM
for _ in {1..60}; do
  kill -0 "$api" "$worker"
  if curl --noproxy '*' -fsS http://127.0.0.1:9090/ready >/dev/null 2>&1; then break; fi
  sleep 1
done
curl --noproxy '*' -fsS http://127.0.0.1:9090/ready >/dev/null
kill -0 "$api" "$worker"
# Use the same isolated API for both clients, with a fresh Vite process for each.
VITE_SPLIT_DEMO=0 TEST_SPLIT_DEMO=0 npm run test:e2e
VITE_SPLIT_DEMO=1 TEST_SPLIT_DEMO=1 npm --prefix frontend run test:e2e -- tests/split-demo.spec.ts
