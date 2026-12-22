import assert from "node:assert/strict";

// Separate end-to-end Node timings. These do not contribute to k6 latency.
async function get(path) {
  const response = await fetch("http://127.0.0.1:59090" + path, { redirect: "error" });
  assert.equal(response.status, 200, path);
  return response.json();
}

async function sample(path) {
  const before = await get("/metrics");
  const start = performance.now();
  const data = await get(path);
  const ms = performance.now() - start;
  const after = await get("/metrics");
  return {
    data,
    measurement: {
      ms,
      hits: after.cache.hits - before.cache.hits,
      misses: after.cache.misses - before.cache.misses,
      queries: after.database.queries - before.database.queries,
    },
  };
}

async function compare(path) {
  const cold = await sample(path);
  const warm = await sample(path);
  assert.deepEqual(cold.data, warm.data);
  return { path, first: cold.measurement, repeat: warm.measurement };
}

const feed = await compare("/api/v1/posts?limit=50&feed=global");
const profiles = [];
for (let i = 1; i <= 50; i++) profiles.push(await compare("/api/v1/users/user_" + i));
console.log(JSON.stringify({ feed, profiles }, null, 2));
