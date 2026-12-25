# FLsocial 2.0

A photo and text sharing app built with React, Express and PostgreSQL. Browse a public feed, follow people, reply to a post or pick up a private conversation after reconnecting.

[![Verify FLsocial](https://github.com/FRANCOIS128/FLSocialWeb/actions/workflows/ci.yml/badge.svg)](https://github.com/FRANCOIS128/FLSocialWeb/actions/workflows/ci.yml)

**[Open the live demo](https://flsocial-v2.vercel.app/)** · [Run locally](#run-locally) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Test results](docs/results/) · [Performance lab](benchmarks/)

Browse without an account or [sign in](https://flsocial-v2.vercel.app/login) with **demo** / **SocialDemo27**. While Render wakes up, you can browse sample posts, open photos or fill in the sign-in form. The feed switches to live data automatically. This [shared demo](demo/) resets on restart. Use sample data only.

![FLsocial home feed with a photo taken near Mount Fuji, a composer and follow suggestions](docs/screenshots/home.png)

## Run locally

From the repository root, with Docker and Compose v2 installed, run

```sh
docker compose up --build
```

Open [localhost:8080](http://localhost:8080). Sign in as **demo** with **SocialDemo27**, or register two accounts in different browser profiles to try messaging. The local stack includes a private MinIO bucket and synthetic accounts. Only an empty local database is seeded. No cloud account or private environment file is needed. Use `docker compose stop` to retain your data.

[Swagger UI](http://localhost:8080/api/docs/) exposes the versioned API. The [OpenAPI document](docs/openapi.json) is also available offline.

## What changed

| Area | Original app | FLsocial 2.0 |
| --- | --- | --- |
| Feed | Latest 50 posts, every liker ID loaded | Global and following feeds, search, profile timelines, keyset pagination and page-scoped counts |
| Interactions | Text posts and a like toggle | Editable image posts, threaded replies, idempotent likes, follows, private bookmarks and activity notifications |
| Accounts | Bearer token in local storage | In-memory access token, rotating HttpOnly cookie, session list, per-device revocation and editable profiles |
| Messages | Static sidebar | Private conversations with persisted history, Socket.IO updates and unread counts |
| Images | Bundled examples | Validated uploads, Sharp WebP derivatives, background retries and orphan cleanup |
| Engineering | Schema push and a connection check | Additive migrations, isolated tests, query plans, k6 workloads, Compose and GitHub Actions |

<p>
  <img src="docs/screenshots/mobile.png" alt="Mobile dark mode feed" width="22%">
  <img src="docs/screenshots/profile.png" alt="Profile timeline with follower links" width="73%">
</p>

## Architecture

```mermaid
flowchart LR
  Client[React and TanStack Query] -->|HTTP and Socket.IO| Proxy[nginx]
  Proxy --> API[Express modular monolith]
  API -->|Prisma and parameterized SQL| DB[(PostgreSQL)]
  API -->|Public cache and BullMQ jobs| R[(Redis)]
  API -->|Private originals| S[(S3 or MinIO)]
  R --> W[Sharp worker]
  W -->|WebP and thumbnails| S
  W -->|Job state| DB
```

- **Client** uses strict TypeScript, Vite, Tailwind CSS, React Router, React Hook Form and Zod. Optimistic controls display pending changes and restore confirmed state on failure.
- **API** uses Express 5, Prisma 6 and PostgreSQL. A conditional update rotates refresh tokens. Unique constraints decide which concurrent write creates a relationship and its notification.
- **Delivery** uses Socket.IO to signal changes. The browser fetches authorised records after reconnecting. BullMQ keeps image conversion outside request handling. The API and worker share one backend image.

See the [data model, authentication flow and cache policy](docs/architecture.md) and [image and message lifecycles](docs/async.md).

## Measured performance

The local k6 experiment used four virtual users for 15 seconds per case. Each anonymous request returned 50 posts. The fixture held 10,000 users, 100,000 posts and 500,000 likes. The v2 stages added 100,000 comments and 100,000 follows.

| Anonymous feed | p95 latency | Requests/s | PostgreSQL execution ms/request |
| --- | ---: | ---: | ---: |
| Original | 215.53 ms | 26.86 | 133.443 |
| Revised query before new indexes | 451.42 ms | 11.25 | 343.739 |
| Revised query with indexes | 16.71 ms | 414.72 | 1.666 |
| Indexed with warm Redis | 16.54 ms | 453.55 | 0.000 |

The first rewrite was slower. PostgreSQL scanned 100,000 comments for each candidate post. The composite index changed those scans to bounded lookups. Redis had little effect on p95 in this trial, but served all 6,806 repeated reads without a feed query. The authenticated mixed workload reached 282.61 operations/s at 30.47 ms p95.

The [full comparison](benchmarks/README.md) includes the original pre-upgrade measurements, a competing-build run, query plans, resource samples and the [raw results](benchmarks/results/). These short trials ran on a shared development machine. They do not establish production capacity.

## Verification

Use Node 22.20, npm and Docker. These commands start isolated test infrastructure, rehearse an upgrade from a populated database and run the application tests.

```sh
npm run setup
npm run lint && npm run typecheck && npm run build
npm run test:infra && npm run test:migration
npm test
(cd frontend && npx playwright install chromium)
npm run e2e
```

The [local checks](docs/results/) passed 25 Vitest and Supertest tests with 88.55% backend line coverage. Seven Playwright tests cover the app and the standalone demo, including session recovery, two-device messaging and startup delays. [GitHub Actions](https://github.com/FRANCOIS128/FLSocialWeb/actions/workflows/ci.yml) repeats the checks, builds the containers and verifies the public entry point. To reproduce the benchmark with the original Git history and pnpm available, see the [lab instructions](benchmarks/README.md#reproduce).

## Operating limits

The reference deployment uses one Socket.IO gateway and a per-process sign-in limiter. Search is a literal substring scan. Public cache invalidation is best effort during a Redis outage. A crash between writing an original and enqueueing its job can leave a pending upload for cleanup. The project does not include a hosted availability target or a moderation service.

[Development and tests](docs/testing.md) · [Staging, migration and rollback](docs/deployment.md) · [Upgrade plan](UPGRADE_PLAN.md)
