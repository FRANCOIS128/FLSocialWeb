# Disposable public demo

The image runs the React client, API, Socket.IO, Sharp worker, PostgreSQL, Redis and MinIO in one container. It exposes one HTTP port. The database and storage services listen on loopback. Each boot creates a fresh database, private bucket and random credentials under a new temporary directory. Remove the container after use to discard all old files.

Use synthetic data only. The **demo** account with password **SocialDemo27** is shared. Visitors can read its messages, change its profile and end other demo sessions. For a two-person walkthrough, register two sample accounts in separate browser profiles. Do not enter personal data, reuse a real password or upload private photos.

## Try locally

Run from the repository root.

```sh
docker build -f demo/Dockerfile -t flsocial:demo .
docker run --rm --memory=512m -p 127.0.0.1:7860:7860 flsocial:demo
```

Open [the feed](http://localhost:7860) and check [readiness](http://localhost:7860/ready).

## Host one instance

Use Docker with the repository root as the build context, `demo/Dockerfile` as the Dockerfile and `/ready` as the health check. Terminate TLS at the platform proxy and enable WebSocket upgrades. The app uses `PORT` (default 7860) and reads its public origin from `RENDER_EXTERNAL_URL` or `SPACE_HOST`. For another provider set `DEMO_ORIGIN` to a single HTTPS origin without a trailing slash. Open the direct HTTPS link to avoid third-party cookie restrictions.

Do not connect a production database, mount persistent storage, or add provider keys. API and worker share a single process in this image. A sleeping host may take time to restart and resets all activity. See the [production guide](../docs/deployment.md) for a separate, persistent installation.

The [CI workflow](../.github/workflows/ci.yml) starts a local copy with the same 512 MiB limit and checks readiness, the login page, private metrics and the shared account. It never contacts the hosted demo.
