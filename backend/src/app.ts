import swagger from 'swagger-ui-express'
import { specification } from './openapi.js'
import { randomUUID } from 'node:crypto'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookies from 'cookie-parser'
import { db, database } from './db.js'
import { env, logger, origins } from './config.js'
import { errors, HttpError } from './http.js'
import { authRouter, requireAuth } from './auth.js'
import { posts } from './social/posts.js'
import { comments } from './social/comments.js'
import { users } from './social/users.js'
import { liveRouter } from './live/index.js'
import { mediaRouter } from './media/index.js'
import { cache, redis } from './cache.js'

export const app = express()
app.disable('x-powered-by')
if (env.TRUST_PROXY_HOPS) app.set('trust proxy', env.TRUST_PROXY_HOPS)
app.use((req, res, next) => {
  const start = performance.now()
  req.requestId = randomUUID()
  res.set({ 'X-Request-Id': req.requestId, 'Cache-Control': 'no-store' })
  res.on('finish', () =>
    logger.info(
      {
        requestId: req.requestId,
        method: req.method,
        route: req.route?.path,
        status: res.statusCode,
        ms: Math.round(performance.now() - start),
      },
      'HTTP',
    ),
  )
  next()
})
app.use(helmet())
app.use(
  cors({
    credentials: true,
    origin(value, done) {
      if (value && !origins.includes(value)) return done(new HttpError(403, 'Origin not allowed'))
      done(null, true)
    },
  }),
)
app.use(express.json({ limit: '32kb' }), cookies())
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})
app.get('/ready', async (_req, res) => {
  try {
    await db.$queryRaw`SELECT 1 FROM "Session" LIMIT 1`
    res.json({ status: 'ready', cache: redis.status })
  } catch {
    res.status(503).json({ status: 'unavailable' })
  }
})
if (env.NODE_ENV !== 'production')
  app.get('/metrics', (_req, res) => {
    res.json({ database, cache })
  })
app.get('/api/openapi.json', (_req, res) => {
  res.json(specification)
})
app.use('/api/docs', swagger.serve, swagger.setup(specification))
app.use('/api/v1/auth', authRouter)
app.use('/api/v1', users, posts, comments, mediaRouter)
app.use('/api/v1', requireAuth, liveRouter)
app.use(() => {
  throw new HttpError(404, 'Route not found')
})
app.use(errors)
