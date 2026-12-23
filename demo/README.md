# Disposable public demo

The image runs the React client, API, Socket.IO, Sharp worker, PostgreSQL, Redis and MinIO in one container. It exposes one HTTP port. PostgreSQL accepts only a private Unix socket. Redis and MinIO listen on loopback. Each boot starts with a new working directory, private bucket and fresh application keys.

The Docker build runs migrations and the local seed in a network-isolated stage. The running image unpacks a clean copy of that synthetic database and shifts the sample timestamps by the time since the build. Both stages use the same PostgreSQL binaries. Rebuild after changing the schema or seed. Remove the container after use to discard all old files.

The build also creates WebP previews for the bundled photos and avatars. The feed reserves their dimensions before loading. The full-size viewer still uses the originals, and visitor uploads follow the normal media pipeline.

Use synthetic data only. The **demo** account with password **SocialDemo27** is shared. Visitors can read its messages, change its profile and end other demo sessions. For a two-person walkthrough, register two sample accounts in separate browser profiles. Do not enter personal data, reuse a real password or upload private photos.

## Standalone demo frontend

Share [flsocial-v2.vercel.app](https://flsocial-v2.vercel.app/). Vercel serves the page and bundled photos while [the Render instance](https://flsocial-2-demo.onrender.com/) wakes up. The seven preview posts come from the synthetic seed. Visitors can open photos and fill in the login form. The app waits for a JSON response with `status: ready` from `/ready` before restoring the session and requesting posts. If the connection fails, visitors can retry.

[The Vercel routes](vercel.json) forward `/ready`, `/api/v1/*` and `/socket.io/` to the same disposable Render instance. They translate the exact public frontend Origin to the Render Origin. Update both origins if the hosts change. Refresh cookies belong to the site where the visitor signs in. This build uses Socket.IO long polling because the external rewrite rejected WebSocket upgrades.

To prepare an update from the repository root, export to a fresh directory and inspect the upload list.

```sh
site=$(mktemp -d)
docker build -f demo/Dockerfile --target vercel --build-arg VITE_SPLIT_DEMO=1 \
  --output "type=local,dest=$site" .
(cd "$site" && vercel deploy --dry --prod --project flsocial-v2 --scope francois128s-projects)
```

The export contains `index.html`, `mark.svg`, `assets/`, `images/` and `vercel.json`. Git deployments are disabled for this site. To publish an approved update, repeat the deployment command from that directory without `--dry`. Check the public homepage, sign in, open Messages, reload and sign out. The Render instance and its database are separate from this upload.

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
