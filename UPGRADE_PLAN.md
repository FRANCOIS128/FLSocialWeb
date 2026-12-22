# FLsocial 2.0 upgrade plan

## Audit at fe02c46

The checkout started clean on main. Private environment files, the untracked SQLite file and any hosted services are outside this upgrade. Use an isolated local PostgreSQL cluster, synthetic data and explicit settings for every test. Do not run the old setup, push or seed commands against an existing database.

- The Vite client uses imperative JS, Axios and GSAP. Registration, login, restore, publishing and optimistic likes are connected. The sidebars and other interactions include static data. Preserve the indigo brand, responsive three-column concept, public images and relative image paths. Replace the runtime and static interactions with typed routes and real server state.
- Express 4 exposes public health, register, login, optional-auth posts, protected me, create and like toggle. Retain bcrypt compatibility and the original case-sensitive username rules. A day-long JWT in browser storage has no revocation. Registration and toggle both read before writing. Error handling is duplicated and the default CORS policy is permissive.
- Prisma 6 models User, Post and Like with text IDs, cascades, unique username and post/user edge and a time index. Preserve all columns and constraints. The feed stops at 50, sorts only by timestamp and loads every liker ID as well as counts. Preserve a baseline before changing this path. Measure page-scoped queries with and without composite indexes, then cache only viewer-independent results.
- No migration history. Build currently runs schema push. One script can reset the database. Replace these paths with an explicit baseline and additive migrations. Keep v1-readable rows and document a reversible application cutover.
- The old test command checks connectivity only. No integration, browser, concurrency, CI or performance suite. Render builds mutate the database. The backend-only container lacks the rest of the stack. Provide a local Compose topology, a separate test environment, locked packages, and manual release gates.

## Delivery sequence

The phase checklist lives in [TASKS.md](TASKS.md). Freeze the v1 workload first. Introduce strict TypeScript, isolated tests and a versioned HTTP contract before implementing sessions and core social actions. Benchmark viewer-safe reads. Integrate React against those endpoints, then media and realtime features. Finally validate the containers, rerun comparable workloads and publish evidence in this checkout only.

## Acceptance criteria

A clean install can migrate an empty database and adopt a populated v1 schema without losing data. Tests exercise the actual API, PostgreSQL constraints, browser, cache failure, worker, storage and socket connections. Performance claims must identify the dataset, build, workload, measurement boundary and limitations. No live deployments, paid resources or real credentials are needed.

## Outcome

All eleven local stages are complete. [The tracker](TASKS.md) links the checks and measurements. The implementation retained the original assets, credential format and database columns. It replaced the obsolete clients, unversioned routes and build-time schema push. The main benchmark demonstrated a regression before indexing and only a small additional change in feed p95 from Redis. The decision to keep a narrow cache is based on the reduction in database work. Deployment remains manual.
