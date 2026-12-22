import { defineConfig } from 'vitest/config'
import { randomBytes } from 'node:crypto'
export default defineConfig({
  envDir: false,
  test: {
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 20000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://fltest:local-test-only@127.0.0.1:55432/flsocial_test?connection_limit=12',
      REDIS_URL: 'redis://127.0.0.1:56379/1',
      ACCESS_TOKEN_SECRET: randomBytes(48).toString('hex'),
      S3_ENDPOINT: 'http://127.0.0.1:59000',
      S3_BUCKET: 'flsocial-test',
      S3_ACCESS_KEY: 'fltest',
      S3_SECRET_KEY: 'local-test-only',
      CORS_ORIGIN: 'http://localhost:5173',
    },
    coverage: {
      thresholds: { lines: 80, statements: 80, functions: 80 },
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary', 'html'],
    },
  },
})
