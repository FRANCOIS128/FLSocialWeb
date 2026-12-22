import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const root = process.argv[2] ?? "results";
const read = (name) => readFileSync(root + "/" + name, "utf8");
const json = (name) => JSON.parse(read(name + ".json"));
const mean = (xs) => xs.reduce((a,b) => a + b, 0) / xs.length;
const workloads = [
  "v1-feed", "optimized-feed", "indexed-feed", "warm-feed",
  "indexed-profile", "warm-profile", "indexed-following", "indexed-comments",
  "mixed", "create", "like",
];

console.log("# Measured workloads\n");
console.log("| Run | Requests | Mean ms | p50 | p95 | p99 | Req/s | Errors | DB ms/op | Cache hits | Node CPU | PG CPU | Redis CPU | Node MiB¹ |");
console.log("|:----|---------:|--------:|----:|----:|----:|------:|-------:|---------:|-----------:|---------:|-------:|----------:|----------:|");

for (const run of workloads) {
  if (!existsSync(root + "/" + run + ".json") && process.argv.includes("--partial")) continue;
  const { metrics } = json(run);
  const t = metrics.operation_ms;
  const { count, rate } = metrics.operations;
  assert.equal(metrics.operation_errors.value, 0, run);
  assert.ok(count > 0 && metrics.checks.passes === count, run);
  const logins = ["indexed-following", "mixed", "create", "like"].includes(run) ? 1 : 0;
  assert.equal(metrics.http_reqs.count, count + logins, run);
  assert.equal(metrics.http_req_failed.value, 0, run);
  const sql = read(run + "-sql.tsv").trim().split("\n").slice(1);
  const dbMs = sql.reduce((sum, line) => sum + Number(line.split("\t")[1]), 0);
  let hitRate = "–";
  if (run !== "v1-feed") {
    const before = json(run + "-before").cache;
    const after = json(run + "-after").cache;
    const hits = after.hits - before.hits;
    const misses = after.misses - before.misses;
    assert.equal(after.errors - before.errors, 0, run);
    if (hits + misses) hitRate = (hits / (hits + misses) * 100).toFixed(2) + "%";
  }
  const resources = read(run + "-resources.txt");
  const collect = (pattern, group = 1) => Array.from(resources.matchAll(pattern), m => Number(m[group]));
  const cpu = [
    collect(/ node\s+([.\d]+)/g),
    collect(/flbench-v1 ([.\d]+)%/g),
    collect(/flbench-redis ([.\d]+)%/g),
  ].map((samples) => {
    assert.ok(samples.length > 0, "CPU samples missing for " + run);
    return mean(samples).toFixed(1) + "%";
  });
  const nodePeak = Math.max(...collect(/ node\s+[.\d]+\s+(\d+)/g)) / 1024;
  const times = [t.avg, t["p(50)"], t["p(95)"], t["p(99)"], rate].map(n => n.toFixed(2));
  console.log("| " + [
    run, count, ...times, (100 * metrics.operation_errors.value) + "%",
    (dbMs / count).toFixed(3), hitRate, ...cpu, nodePeak.toFixed(1),
  ].join(" | ") + " |");
}
console.log("\n¹ Peak sampled resident memory. CPU is the arithmetic mean of periodic process and container samples. One saturated CPU core corresponds to 100% in Docker. DB ms/op sums PostgreSQL statement execution time and divides by measured operations, including one setup login in authenticated runs. A dash means there were no cache lookups or no instrumentation.");
if (existsSync(root + "/cache-probe.json")) {
  const { feed, profiles } = json("cache-probe");
  console.log("\n## First read and immediate repeat\n");
  console.log("| Resource | Pairs | First mean ms | Repeat mean ms | First misses | Repeat hits | Queries on repeats |");
  console.log("|:---------|------:|--------------:|---------------:|-------------:|------------:|-------------------:|");
  for (const [label, pairs] of [["Feed", [feed]], ["Profiles", profiles]]) {
    const totals = (key, metric) => pairs.reduce((sum, p) => sum + p[key][metric], 0);
    console.log("| " + [label, pairs.length, ...["first", "repeat"].map(
      key => mean(pairs.map(p => p[key].ms)).toFixed(2)),
      totals("first", "misses"), totals("repeat", "hits"), totals("repeat", "queries"),
    ].join(" | ") + " |");
  }
  console.log("\nThese sequential Node fetch samples include parsing and use a fresh Redis instance with warm PostgreSQL buffers. The first feed pair also includes API startup effects. Compare k6 workloads for steady-state behaviour.");
}
