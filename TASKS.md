# Upgrade tracker

- [x] 1. Repository audit and isolated v1 baseline
- [x] 2. Strict TypeScript, test harness and service lifecycle
- [x] 3. Additive migrations, session rotation and ownership
- [x] 4. Social API, search and cursor pagination
- [x] 5. Query plans and Redis cache
- [x] 6. React application and browser flows
- [x] 7. Media pipeline, worker and cleanup
- [x] 8. Private conversations, notifications and reconnect
- [x] 9. Local Compose stack and CI
- [x] 10. Comparable k6 runs and measurements
- [x] 11. Documentation and regression checks

## Evidence

1. The original feed ran on synthetic local data before the new query was written. See [preflight timings](benchmarks/results/pre-upgrade/baseline-preflight.json). These are distinct from the later k6 runs.
2. Strict API and browser scaffolds in place. Linux API build and lint passed. The isolated local stack returned a ready response and a live feed. Test configuration selects separate local PostgreSQL databases and Redis namespaces.
3. Rehearsed v1 adoption on a populated local fixture. All assertions passed and Prisma found no difference. Access expiry, duplicate registration, rotation race, revocation and browser origin tests passed.
4. Post and comment ownership, concurrent retries, duplicate notifications, search and keyset pagination passed against PostgreSQL.
5. Measured a single SQL statement per anonymous page. Verified invalidation, viewer isolation and disconnected Redis fallback. Index and k6 evidence is tracked under phase 10.
6. Checked desktop and mobile layouts against local demo records. The Playwright session and two-account interaction flows passed. See [browser captures](docs/screenshots/).
7. MinIO, Sharp and BullMQ passed five end-to-end API/worker checks including retries, duplicate delivery, failure and cleanup.
8. Five real socket and database checks passed, covering inbox privacy, reconnect, read status and concurrent sends.
9. Both Docker images built. The nginx entry point served the SPA and all 43 Swagger operations. [Hosted CI](https://github.com/FRANCOIS128/FLSocialWeb/actions/runs/51120095420) passed, including a clean Compose build.
10. Reproduced the full local k6 series with the original archived source, index plans and warm cache probes. See the [comparison](benchmarks/README.md).
11. [Final verification](docs/results/), [API contract](docs/openapi.json), and [release guide](docs/deployment.md) complete. Source-only archive rebuilt both images after extraction. The [isolated demo](demo/) passed the public browser checks. Production data and the legacy installation remain separate.

## Standalone demo

- [x] Serve the [Vercel frontend](https://flsocial-v2.vercel.app/) while the disposable Render API starts. Confirm sign-in, session restoration, Socket.IO polling and sign-out through the public URL.
- [x] Include readiness delays, retries and form retention in the [browser checks](docs/testing.md).
