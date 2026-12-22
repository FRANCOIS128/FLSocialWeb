FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY frontend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --include=optional --no-audit --no-fund --prefer-offline \
    && node -e "require('lightningcss'); require('@tailwindcss/oxide')"
COPY frontend/src ./src
COPY frontend/public ./public
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
ARG VITE_SPLIT_DEMO=0
RUN VITE_DEMO_IMAGES=1 npm run build

FROM node:22-bookworm-slim AS api
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PRISMA_SKIP_POSTINSTALL_GENERATE=1
COPY backend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund --prefer-offline
COPY backend/prisma.config.ts ./
COPY backend/prisma/schema.prisma ./prisma/
RUN npm run generate
COPY backend/prisma/migrations ./prisma/migrations
COPY backend/tsconfig*.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM chainguard/minio@sha256:bfa661bc333439608b9b8c84e97db9c9129345c03f200de971f75ab80f97f01b AS minio
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
RUN apt-get -o Acquire::Retries=4 update && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=4 install -y --no-install-recommends \
    postgresql-15 redis-server ca-certificates openssl tini \
    && rm -rf /var/lib/apt/lists/*
COPY --from=minio /usr/bin/minio /usr/local/bin/minio
COPY --from=api /app/node_modules ./node_modules
COPY --from=api /app/dist ./dist
COPY --from=api /app/prisma ./prisma
COPY --from=api /app/prisma.config.ts /app/package.json ./
USER 1000:1000
ENV PATH="/usr/lib/postgresql/15/bin:${PATH}" PORT=7860

FROM runtime AS template
COPY demo/template.sh ./
RUN --network=none bash template.sh

FROM api AS previews
COPY --from=web /app/dist ./public
COPY demo/images.mjs ./
RUN --network=none node images.mjs

# Export only static files and routing configuration, never the API image or its database.
FROM scratch AS vercel
COPY --from=previews /app/public /
COPY demo/vercel.json /vercel.json

FROM runtime
COPY --from=template --chown=1000:1000 /tmp/demo-db.tar.gz ./
COPY --from=previews /app/public ./public
COPY demo/boot.sh demo/server.mjs ./
EXPOSE 7860
ENTRYPOINT ["/usr/bin/tini","--","bash","boot.sh"]
