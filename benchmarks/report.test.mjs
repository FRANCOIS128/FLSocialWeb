import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

function report(...args) {
  return execFileSync(process.execPath, ["report.mjs", ...args], {
    cwd: import.meta.dirname,
    encoding: "utf8",
  });
}

test("recorded workloads and cache probes reproduce the published report", () => {
  const published = readFileSync(new URL("./results/summary.md", import.meta.url), "utf8");
  assert.equal(report(), published);
});

test("partial runs include only the workloads captured before the upgrade", () => {
  const partial = report("results/pre-upgrade", "--partial");
  const rows = partial.split("\n").filter(line => line.startsWith("| "));
  assert.equal(rows.length, 2);
  assert.match(rows[1], /^\| v1-feed \|/);
});
