import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const root = process.argv[2] ?? "results";
const read = (name) => readFileSync(root + "/" + name, "utf8");
const json = (name) => JSON.parse(read(name + ".json"));
const mean = (samples) => samples.reduce((sum, value) => sum + value, 0) / samples.length;
const partial = process.argv.includes("--partial");

const workloads = [
  "v1-feed", "optimized-feed", "indexed-feed", "warm-feed",
  "indexed-profile", "warm-profile", "indexed-following", "indexed-comments",
  "mixed", "create", "like",
];

function cacheHitRate(run) {
  if (run === "v1-feed") return "–";
  const before = json(run + "-before").cache;
  const after = json(run + "-after").cache;
  const hits = after.hits - before.hits;
  const misses = after.misses - before.misses;
  assert.equal(after.errors - before.errors, 0, run);
  return hits + misses ? (hits / (hits + misses) * 100).toFixed(2) + "%" : "–";
}

function resourceColumns(run) {
  const log = read(run + "-resources.txt");
  const samples = (pattern) => Array.from(log.matchAll(pattern), match => Number(match[1]));
  function cpu(pattern) {
    const values = samples(pattern);
    assert.ok(values.length > 0, "CPU samples missing for " + run);
    return mean(values).toFixed(1) + "%";
  }

  const peakKiB = Math.max(...samples(/ node\s+[.\d]+\s+(\d+)/g));
  return [
    cpu(/ node\s+([.\d]+)/g),
    cpu(/flbench-v1 ([.\d]+)%/g),
    cpu(/flbench-redis ([.\d]+)%/g),
    (peakKiB / 1024).toFixed(1),
  ];
}

function workloadRow(run) {
  const { metrics } = json(run);
  const { count, rate } = metrics.operations;
  const logins = ["indexed-following", "mixed", "create", "like"].includes(run) ? 1 : 0;
  assert.equal(metrics.operation_errors.value, 0, run);
  assert.ok(count > 0 && metrics.checks.passes === count, run);
  assert.equal(metrics.http_reqs.count, count + logins, run);
  assert.equal(metrics.http_req_failed.value, 0, run);

  const sql = read(run + "-sql.tsv").trim().split("\n").slice(1);
  const dbMs = sql.reduce((sum, line) => sum + Number(line.split("\t")[1]), 0);
  const latency = metrics.operation_ms;
  const timings = [latency.avg, latency["p(50)"], latency["p(95)"], latency["p(99)"], rate];
  return [
    run, count, ...timings.map(value => value.toFixed(2)),
    (100 * metrics.operation_errors.value) + "%", (dbMs / count).toFixed(3),
    cacheHitRate(run), ...resourceColumns(run),
  ];
}

function probeRow(label, pairs) {
  const duration = key => mean(pairs.map(pair => pair[key].ms)).toFixed(2);
  const total = (key, metric) => pairs.reduce((sum, pair) => sum + pair[key][metric], 0);
  return [
    label, pairs.length, duration("first"), duration("repeat"),
    total("first", "misses"), total("repeat", "hits"), total("repeat", "queries"),
  ];
}

function printRow(columns) {
  console.log("| " + columns.join(" | ") + " |");
}

console.log("# Measured workloads\n");
console.log("| Run | Requests | Mean ms | p50 | p95 | p99 | Req/s | Errors | DB ms/op | Cache hits | Node CPU | PG CPU | Redis CPU | Node MiB¹ |");
console.log("|:----|---------:|--------:|----:|----:|----:|------:|-------:|---------:|-----------:|---------:|-------:|----------:|----------:|");

for (const run of workloads) {
  if (partial && !existsSync(root + "/" + run + ".json")) continue;
  printRow(workloadRow(run));
}
console.log("\n¹ Peak sampled resident memory. CPU is the arithmetic mean of periodic process and container samples. One saturated CPU core corresponds to 100% in Docker. DB ms/op sums PostgreSQL statement execution time and divides by measured operations, including one setup login in authenticated runs. A dash means there were no cache lookups or no instrumentation.");
if (existsSync(root + "/cache-probe.json")) {
  const { feed, profiles } = json("cache-probe");
  console.log("\n## First read and immediate repeat\n");
  console.log("| Resource | Pairs | First mean ms | Repeat mean ms | First misses | Repeat hits | Queries on repeats |");
  console.log("|:---------|------:|--------------:|---------------:|-------------:|------------:|-------------------:|");
  printRow(probeRow("Feed", [feed]));
  printRow(probeRow("Profiles", profiles));
  console.log("\nThese sequential Node fetch samples include parsing and use a fresh Redis instance with warm PostgreSQL buffers. The first feed pair also includes API startup effects. Compare k6 workloads for steady-state behaviour.");
}
