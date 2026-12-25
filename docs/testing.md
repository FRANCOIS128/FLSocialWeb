# Local development and verification

## Try the product

Use Docker with Compose v2 and BuildKit. From the repository root run `docker compose up --build`. Visit [FLsocial](http://localhost:8080) and sign in with the local demo account listed in the README, or create two new accounts in different browser profiles. The first startup runs migrations and creates sample records only when the local database has no users. PostgreSQL, Redis and MinIO use named volumes. The nginx port is bound to loopback. Run `docker compose stop` to stop the stack and retain its state.

## Development and CI scripts

Use Node 22.20 and npm 10. There are two independent lockfiles. A production checkout with existing environment files does not need to copy or overwrite them. The API uses process variables, Prisma uses prisma.config.ts and Vite accepts an explicit VITE_API_URL at build time. Use a dedicated local shell. The root scripts below select test settings explicitly.

```sh
npm run setup
npm run lint
npm run typecheck
npm run build
npm run test:infra
npm run test:migration
npm test
(cd frontend && npx playwright install chromium)
npm run e2e
```

The [test stack](../compose.test.yaml) uses loopback ports 55432, 56379 and 59000. Integration tests use flsocial_test, Redis database 1 and the flsocial-test bucket. Browser tests use flsocial_e2e, Redis database 2 and the flsocial-e2e bucket. The migration rehearsal creates a separate local database per run, preserves its fixture for inspection and checks schema drift. No database reset is needed. Tests create unique accounts and can be run repeatedly. Avoid running two copies of the worker suite against the same queue.

The browser runner checks the standard client first, then starts Vite again with `VITE_SPLIT_DEMO=1` and runs [three demo tests](../frontend/tests/split-demo.spec.ts). They intercept only `/ready` to control the delay or failure. The feed and session requests go to the isolated API. Both passes run under `npm run e2e` and in GitHub Actions.

The browser runner requires free ports 9090 and 5178, starts the compiled API and worker, then starts Vite through Playwright. To use an installed Chrome browser instead of a managed Chromium binary, set PW_CHANNEL=chrome. On a Linux runner install Playwright system dependencies as shown in [CI](../.github/workflows/ci.yml). Test artefacts remain in backend/coverage and frontend/test-results. Stop the isolated services with `docker compose -f compose.test.yaml stop`.

For a local interactive session with the same fixtures, run the following commands in separate terminals after setup, build and test:infra. Restart the API and worker after backend builds. Vite reloads client changes.

```sh
node scripts/local.mjs seed
node scripts/local.mjs server
node scripts/local.mjs worker
npm --prefix frontend run dev -- --port 5178
```

Browse [localhost:5178](http://localhost:5178). To use a separate development database and watch backend files, export development variables as described in [the template](../backend/.env.example), select an isolated database and bucket, run migrations, then use `npm run dev:backend`. Run the compiled worker with the same settings. Keep credentials out of Vite variables.

## What the checks establish

| Suite | Acceptance criteria |
| --- | --- |
| Unit | Input bounds, UTF-8 password limit, invalid cursors, timestamp ties and image-only posts |
| Auth | Duplicate registration race, bcrypt compatibility, malformed requests, CORS, CSRF header, JWT expiry, refresh race, logout, session ownership and throttling |
| Social | Post and comment CRUD, cross-thread reply rejection, concurrent PUT/DELETE, edge counts, ownership, profile updates, search and keyset continuation after a deleted boundary |
| Cache | Public and viewer-specific separation, disconnected Redis fallback, coalescing, retries, late readers and invalidation |
| Contract | OpenAPI route inventory versus mounted Express routers and the served document |
| Media | Real uploads to MinIO, Sharp output dimensions, file validation, worker retries, failure, cleanup and attachment contention |
| Live | Real sockets over an ephemeral HTTP server, membership, notification routing, reconnect, message ordering, idempotency and unread state |
| Playwright | Browser authentication, device revocation, uploads, publishing, edits, follow, notifications, comments, bookmarks, search and bidirectional chat |

Vitest includes every TypeScript file under backend/src, including entry points, seed and configuration. The 80% gates apply to lines, statements and functions. Browser and Compose runs are separate checks and are not added to that number. The browser suite uses a narrow viewport for mobile checks. It does not emulate a complete physical phone or cover every browser engine.

## Diagnostics

- Use the HTTP X-Request-Id header to correlate failures with structured API output. JSON errors contain message and requestId. Health reports liveness. Readiness checks the migrated database and reports cache state. The development-only metrics endpoint reports in-process SQL and cache counters.
- A missing Redis server bypasses cache reads. New media requires the queue. Check worker logs, object storage and the job ID when an upload does not reach READY.
- To inspect API or worker logs locally run `docker compose logs --tail=80 backend worker`. The verification scripts never need a production URL. Stop if any required local port is occupied by another application.
- The [benchmark harness](../benchmarks/) runs separately from tests. Avoid concurrent builds during measurements.
