import assert from "node:assert/strict";

const ms = [];
for (let i = 0; i <= 100; i++) {
  const start = performance.now();
  const response = await fetch("http://127.0.0.1:59090/api/posts", { redirect: "error" });
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.posts?.length, 50);
  if (i > 0) ms.push(performance.now() - start);
}
console.log(JSON.stringify({
  measure: "100 sequential Node fetch calls including JSON parse; first request excluded",
  ms,
  mean: ms.reduce((a,b) => a+b, 0) / ms.length,
  p95: ms.slice().sort((a,b) => a-b)[94],
}, null, 2));
