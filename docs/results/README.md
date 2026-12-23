# Verification record

## Hosted checks

[GitHub Actions run 4](https://github.com/FRANCOIS128/FLSocialWeb/actions/runs/51120095420) passed on Ubuntu for [the demo build](https://github.com/FRANCOIS128/FLSocialWeb/commit/258e0700d5cc3d8adf027d3b8f51f6581e607d6a). It checked lint, types, both builds, migration of a populated test database, 25 backend tests, the API export, three Chromium flows and the Compose entry point. The smoke check retries while nginx starts.

The [standalone Vercel frontend](https://flsocial-v2.vercel.app/) was checked in Chrome using the build from `bc0e12b`. At 390 px the page showed seven read-only samples, then switched to nine live posts. The first photo decoded at both 390 and 1366 px without horizontal overflow. The shared account could sign in, open Messages, reload with the session intact and sign out. Socket.IO polling requests succeeded. The two-browser message exchange was tested locally.

The [original all-in-one demo](https://flsocial-2-demo.onrender.com/) runs the [disposable image](../../demo/) on Render. Chrome loaded nine sample posts and decoded photos at desktop and mobile widths. Sign-in, the inbox, a secure WebSocket connection, session restoration after reload and sign-out passed against the public URL. The readiness endpoint reported PostgreSQL and Redis ready. Upload and two-user messaging tests ran in isolated environments. No load test was run against the public service.

## Local verification

The standalone frontend passed all seven Playwright tests against a disposable local backend through a Vite proxy. The three tests enabled by `TEST_SPLIT_DEMO=1` simulate a delayed or failed readiness check and verify photo previews, retry and form input retention. The other four cover guest pagination, parallel loading, session management and two-device interactions. The table below records the earlier baseline.

Local verification used Node 22.20.0 on an Apple M3 Pro, Docker Desktop with Linux ARM64 containers and the locally installed Chrome browser. No hosted database, production frontend or provider account was involved.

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

[Console excerpts](tests.txt) include timings and per-file coverage. [Coverage JSON](coverage.json) uses repository-relative paths. CLI output is from the local run. The first development builds encountered npm metadata and optional native dependency failures. The final local Docker build used a warmed BuildKit cache populated with integrity-checked public npm packages. The production deployment workflow was not invoked.

The browser tests used the Vite proxy on port 5178 and the compiled API and worker on the host. The separate navigation check used the Docker-built SPA and nginx proxy. The measured load scenarios ran independently of both test databases. See [testing](../testing.md) for reproduction.

The exported OpenAPI document passed JSON Schema validation against the [OpenAPI 3.0 schema](https://spec.openapis.org/oas/3.0/schema/2024-10-18). Swagger UI and the exported file agreed on all 43 operations. Both Docker images also built from a separate extraction of the source-only archive. That archive excludes Git history. The v1 benchmark replay needs the original repository history.
