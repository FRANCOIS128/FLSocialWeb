import { execFileSync } from "node:child_process";
import { availableParallelism, cpus, totalmem, release } from "node:os";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
function run(...args) {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}

const files = ["../backend/package-lock.json", "../backend/dist/server.js", "../backend/dist/social/feed.js", "load.js", "seed.sql", "social.sql", "plans.sql"];
const sha256 = Object.fromEntries(files.map(path => [
  path, createHash("sha256").update(readFileSync(path)).digest("hex"),
]));
console.log(JSON.stringify({
  node: process.version,
  host: [process.platform, process.arch, release(), cpus()[0].model],
  logicalProcessors: availableParallelism(),
  memoryBytes: totalmem(),
  docker: run("version", "--format", "{{.Server.Version}}"),
  dockerCpuAndMemoryBytes: run("info", "--format", "{{.NCPU}} {{.MemTotal}}"),
  postgres: run("exec", "flbench-v1", "postgres", "--version"),
  redis: run("exec", "flbench-redis", "redis-server", "--version"),
  k6: run("run", "--rm", "grafana/k6:1.4.2", "version"),
  images: run("image", "inspect", "postgres:16-alpine", "redis:7.4-alpine", "grafana/k6:1.4.2",
    "--format", "{{index .RepoDigests 0}}").split("\n"),
  sha256,
}, null, 2));
