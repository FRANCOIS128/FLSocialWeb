import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import sharp from 'sharp'
import { app } from './dist/app.js'
import { db } from './dist/db.js'
import { redis } from './dist/cache.js'
import { env, logger } from './dist/config.js'
import { startLive, stopLive } from './dist/live/index.js'
import { closeMedia } from './dist/media/index.js'
import { startWorker } from './dist/media/processor.js'

const web = express()
web.disable('x-powered-by')
web.set('env', 'production')
if (env.TRUST_PROXY_HOPS) web.set('trust proxy', env.TRUST_PROXY_HOPS)
const limit = (count) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: count,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Demo limit reached. Try again in 15 minutes.' },
})
web.post('/api/v1/auth/register', limit(6))
web.post('/api/v1/media', limit(12))
const writes = limit(150)
web.use('/api', (req, res, next) =>
  ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : writes(req, res, next),
)
// Forward the original path to the existing API. Keep internal /metrics off the public port.
web.use((req, res, next) =>
  /^\/(?:api(?:\/|$)|health\/?$|ready\/?$)/i.test(req.path) ? app(req, res, next) : next(),
)
web.all('/metrics', (_req, res) => res.sendStatus(404))

web.use(helmet({
  frameguard: false,
  contentSecurityPolicy: {
    directives: {
      frameAncestors: ["'self'", 'https://huggingface.co'],
      imgSrc: ["'self'", 'blob:', 'data:'],
      upgradeInsecureRequests: null,
    },
  },
}))
const notice = `<aside style="padding:6px 12px;text-align:center;background:var(--tint);color:var(--ink);font:13px/1.5 system-ui">
  <strong>Public demo</strong> · <a href="/login" style="text-decoration:underline">Sign in</a> with <b>demo</b> / <b>SocialDemo27</b> ·
  Use sample data only. Everything resets on restart.
</aside>`
const html = (await readFile('public/index.html', 'utf8')).replace('<body>', '<body>' + notice)
const spa = (_req, res) => res.set('Cache-Control', 'no-store').type('html').send(html)
web.get('/index.html', spa)
// Vite fingerprints assets. The bundled sample photos have stable names.
// API responses and HTML never pass through these cache policies.
web.use('/assets', express.static('public/assets', { immutable: true, maxAge: '1y', index: false, redirect: false }))
web.use('/images', express.static('public/images', { maxAge: '1h', index: false, redirect: false }))
web.use(express.static('public', { index: false, redirect: false }))
web.get('/{*path}', (req, res) => req.accepts('html') && !req.path.includes('.') ? spa(req, res) : res.sendStatus(404))

sharp.cache(false)
sharp.concurrency(1)
for (let attempt = 0; attempt < 100; attempt++) {
  const response = await fetch(env.S3_ENDPOINT + '/minio/health/live', { signal: AbortSignal.timeout(1000) }).catch(() => null)
  if (response?.ok) break
  await sleep(150)
}
const worker = await startWorker()
worker.concurrency = 1
const server = createServer(web)
startLive(server)
server.listen(env.PORT, '0.0.0.0', () => logger.info({ port: env.PORT }, 'FLsocial demo ready'))
async function stop() {
  const deadline = setTimeout(() => process.exit(1), 10000).unref()
  await stopLive()
  await worker.close()
  await closeMedia()
  redis.disconnect()
  await db.$disconnect()
  clearTimeout(deadline)
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
