# Release and rollback guide

This guide covers a persistent production installation. Review and disable legacy deployment hooks before replacing the previous app. Its Render build used `prisma db push`, which the v2 Prisma config rejects. The Render blueprint is an opt-in example. Git-triggered Vercel deployments are disabled in `frontend/vercel.json` so a new client cannot automatically replace the old one before the matching API is ready.

## 1. Prepare a staging copy

- Keep a verified database backup, the previous frontend and API artifacts, and a copy of object storage. Rehearse a restore to a separate database. Record row counts and the IDs of representative users, posts and likes in a secure operations log.
- Prepare a private S3-compatible bucket. Grant the API and worker bucket metadata access and the required object read, write and delete permissions under `media/`. Configure object lifecycle for failed transfers and old versions. Do not make the originals public.
- Use a persistent Redis service that supports BullMQ, with a no-eviction policy and a separate database or instance per environment. Budget for memory and queue durability. Set a pooled PostgreSQL URL for the API and worker, with an explicit Prisma `connection_limit` for each. Reserve headroom for migrations and other clients. Use the direct PostgreSQL connection for the migration job.
- Provide secrets through each provider's environment settings. Run `npm ci` and `npm run generate` from `backend/`. Pass environment variables explicitly. Prisma configuration skips implicit dotenv loading.

## 2. Adopt the database

The [three migrations](../backend/prisma/migrations/) are versioned. Review the generated SQL before applying it. Rehearse locally with `npm run test:migration`. For a completely empty new database use `npm run migrate` from `backend/`. For an existing schema created by the original Prisma push, first check it matches [0001](../backend/prisma/migrations/0001_baseline/migration.sql), including types, indexes, foreign keys, nullability and existing migration history. Reconcile any drift on the staging copy. Do not mark an unmatched schema as applied.

During an approved maintenance window, quiesce writes and take a fresh snapshot. Run the following commands once in a protected release job against the direct connection. The first command applies only to the original schema without migration history.

```sh
cd backend
npx prisma migrate resolve --applied 0001_baseline
npm run migrate
npx prisma migrate status
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
```

[Prisma baselining](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining) records the existing objects. The second migration keeps v1 columns and initializes edit timestamps from each post's creation time. It adds the new relationships, uniqueness rules and foreign keys. The third builds indexes. The timestamp backfill and ordinary index builds can block writes. Measure lock duration on a representative staging copy before selecting a release window. Check counts and sample records again. Never run demo seed, schema push or the benchmark against a hosted database.

## 3. Configure and start services

| Setting | Deployed value |
| --- | --- |
| NODE_ENV | production |
| DATABASE_URL | TLS PostgreSQL URL with a bounded pool |
| ACCESS_TOKEN_SECRET | Independent random value of at least 32 characters shared by the API instances |
| REDIS_URL | Private Redis endpoint, TLS where supported |
| S3_ENDPOINT, S3_BUCKET, S3_REGION | HTTPS origin, private bucket and actual region |
| S3_ACCESS_KEY, S3_SECRET_KEY | Scoped storage credentials from the provider |
| CORS_ORIGIN | Comma-separated HTTPS web origins with no trailing slash. Include the API origin if using Swagger there. |
| TRUST_PROXY_HOPS | Number of trusted proxy hops. Leave at zero until verified. |
| COOKIE_CROSS_SITE | false for same-site subdomains, true for separate sites over HTTPS |
| CACHE_ENABLED | true by default. Disable for a controlled diagnostic run. |
| VITE_API_URL | Frontend build variable containing only the public HTTPS API origin |

1. Create the `flsocial-production` environment group and review the [Render blueprint](../render.example.yaml). Confirm service pricing and network access before provisioning. The API uses the image default command and Render's PORT. The worker uses the same image with `node dist/worker.js`. A background service and persistent data stores may incur fees. No migration runs during image build.
2. Start one API replica and the worker. Verify `/health`, `/ready`, a test upload, worker logs, Redis availability and an authenticated Socket.IO connection. [Render WebSockets](https://render.com/docs/websocket) should use the TLS endpoint. Multi-replica room delivery would need a shared adapter and a routing plan.
3. Configure Vercel with root directory `frontend`, npm ci, build command `npm run build` and output `dist`. Set VITE_API_URL before building. [The Vite SPA rewrite](https://vercel.com/docs/frameworks/frontend/vite) is included in frontend/vercel.json. Keep all backend settings out of client variables.
4. Prefer sibling HTTPS domains under one site. On separate provider domains use SameSite=None and Secure with exact credentialed CORS. Browser third-party cookie policies can still block session restoration. See [cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie). Test in the browsers you support.
5. Switch the frontend and API together. The paths and token contract changed. Existing users sign in again using their original passwords. Validate refresh across reload, post and delete, private message recovery and image delivery. Observe status codes, request IDs, queue depth, worker failures and database connection counts.

## Manual workflow

[CI](../.github/workflows/ci.yml) builds and tests locally on a GitHub runner. [Deploy](../.github/workflows/deploy.yml) is a separate manual dispatch. Configure a protected production environment with required reviewers and separate provider hook secrets named RENDER_API_HOOK, RENDER_WORKER_HOOK and VERCEL_WEB_HOOK. Point each hook at main, verify a green CI run and approved migration, and select one service and the exact main SHA. The workflow rechecks main and requests a build of the provider's configured branch. A successful webhook only acknowledges a request. Freeze branch changes until the provider confirms the deployed revision. Repeat for the remaining services and verify the rollout. No credentials are checked in.

## Rollback

Stop new writes and drain the worker. Preserve a snapshot of the upgraded database, Redis jobs and uploaded objects. If the schema is healthy, switch both applications to the prior artifacts without running their former build or push scripts. The additive columns and tables can remain. Keep v2-only writes disabled while v1 is serving. Keep a compatible read endpoint for v2 media URLs, or expect those images to be unavailable until the API returns. Prevent stale v1 tokens from regaining access by rotating the legacy signing secret. Clear or isolate only the affected deployment's cache namespace before resuming v2.

If a migration transaction fails, inspect the actual schema and migration record before resolving its state. A failed index phase can be fixed independently. Prefer forward repairs. If a restore is necessary, restore the backup to a separate database, reconcile post-snapshot changes and validate the object references before redirecting traffic. Restoring over the only copy would lose later writes. Production restore, DNS, proxy and deployment steps have not been exercised here.
