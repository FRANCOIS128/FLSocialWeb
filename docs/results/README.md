# Local verification record

The final verification used Node 22.20.0 on an Apple M3 Pro, Docker Desktop with Linux ARM64 containers and the locally installed Chrome browser. No hosted database, production frontend or provider account was involved.

| Check | Observed result |
| --- | --- |
| npm run lint and npm run typecheck | Passed in both packages |
| npm run build | TypeScript API and Vite client built. Rollup discarded two annotation comments from Zod. |
| npm run test:infra | Both local database migrations current. PostgreSQL and Redis ready. MinIO accepted object operations. |
| npm run test:migration | Populated adoption passed. The v1 ID, hash field, text, URL and like were retained. Prisma schema diff returned zero. |
| npm test | 25/25 across seven files, including five media and five live tests |
| PW_CHANNEL=chrome npm run e2e | 3/3 including two-account interactions, 320 px pagination and session revocation |
| docker compose up -d --build | Migration exited successfully. Frontend, API, PostgreSQL, Redis, MinIO and worker started. |
| Browser through nginx on localhost:8080 | 43 Swagger operations rendered. Guest feed, login, socket connection, reload, inbox and logout passed without page errors. |
| Primary k6 run | All 58,341 operations passed the workload checks. See [measurements](../../benchmarks/results/summary.md). |

[Console excerpts](tests.txt) include timings and per-file coverage. [Coverage JSON](coverage.json) uses repository-relative paths. CLI output is from the local run. The first development builds encountered npm metadata and optional native dependency failures. The final local Docker build used a warmed BuildKit cache populated with integrity-checked public npm packages. Neither a clean remote runner nor the deployment workflow has been executed.

The browser tests used the Vite proxy on port 5178 and the compiled API and worker on the host. The separate navigation check used the Docker-built SPA and nginx proxy. The measured load scenarios ran independently of both test databases. See [testing](../testing.md) for reproduction.

The exported OpenAPI document passed JSON Schema validation against the [OpenAPI 3.0 schema](https://spec.openapis.org/oas/3.0/schema/2024-10-18). Swagger UI and the exported file agreed on all 43 operations. Both Docker images also built from a separate extraction of the source-only archive. That archive excludes Git history. The v1 benchmark replay needs the original repository history.
