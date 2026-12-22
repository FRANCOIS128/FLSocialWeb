import { createHash, randomBytes, randomInt } from 'node:crypto'
import { Router, type RequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import type { User, Prisma } from '@prisma/client'
import { db } from './db.js'
import { env } from './config.js'
import { HttpError, newest, older, page, parsePage, publicUser } from './http.js'
import { revokeSession } from './live/socket.js'

const lifetime = 30 * 24 * 60 * 60 * 1000
const cookieName = 'fl_refresh'
const cookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production' || env.COOKIE_CROSS_SITE,
  sameSite: env.COOKIE_CROSS_SITE ? ('none' as const) : ('lax' as const),
  path: '/api/v1/auth',
}
const invalid = () => new HttpError(401, 'Sign in to continue')
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const generate = () => randomBytes(48).toString('base64url')
const claims = z.object({ sub: z.string(), sid: z.string(), exp: z.number() })
const jwtOptions = { issuer: 'flsocial', audience: 'flsocial-api' }
export async function authenticate(token: string) {
  let result: z.infer<typeof claims>
  try {
    result = claims.parse(
      jwt.verify(token, env.ACCESS_TOKEN_SECRET, { algorithms: ['HS256'], ...jwtOptions }),
    )
  } catch {
    throw invalid()
  }
  const { sub: userId, sid: sessionId, exp } = result
  const active = await db.session.findFirst({
    where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  })
  if (!active) throw invalid()
  return { userId, sessionId, exp }
}
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) throw invalid()
  const identity = await authenticate(token)
  req.userId = identity.userId
  req.sessionId = identity.sessionId
  next()
}
export const optionalAuth: RequestHandler = (req, res, next) =>
  req.get('authorization') ? requireAuth(req, res, next) : next()

type Account = Pick<User, keyof typeof publicUser>
function grant(res: Response, user: Account, session: { id: string; expiresAt: Date }, refresh: string) {
  const accessToken = jwt.sign({ sid: session.id }, env.ACCESS_TOKEN_SECRET, {
    subject: user.id,
    expiresIn: '15m',
    ...jwtOptions,
  })
  res.cookie(cookieName, refresh, { ...cookieOptions, expires: session.expiresAt })
  res.json({ accessToken, user })
}
async function issue(tx: Prisma.TransactionClient, userId: string, token: string) {
  return tx.session.create({
    data: { userId, tokenHash: digest(token), expiresAt: new Date(Date.now() + lifetime) },
  })
}

export const authRouter = Router()
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new HttpError(429, 'Too many sign-in attempts. Try again later.')),
})
authRouter.use((req, _res, next) => {
  if (req.method === 'POST' && req.get('X-FLsocial') !== '1')
    throw new HttpError(403, 'Missing request header')
  next()
})
const credentials = z
  .object({
    username: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_]{3,20}$/, 'Use 3–20 letters, digits or underscores'),
    password: z.string().min(1).max(64),
  })
  .strict()
export const registration = credentials.extend({
  password: z
    .string()
    .min(8)
    .max(64)
    .refine((value) => Buffer.byteLength(value) <= 72, 'Password exceeds 72 UTF-8 bytes'),
})
authRouter.post('/register', limiter, async (req, res) => {
  const { username, password } = registration.parse(req.body)
  const hash = await bcrypt.hash(password, env.NODE_ENV === 'test' ? 5 : 12)
  const refresh = generate()
  const result = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username,
        password: hash,
        displayName: username,
        avatar: '/images/profile/profile_' + randomInt(1, 13) + '.png',
      },
      select: publicUser,
    })
    return { user, session: await issue(tx, user.id, refresh) }
  })
  grant(res.status(201), result.user, result.session, refresh)
})
authRouter.post('/login', limiter, async (req, res) => {
  const { username, password } = credentials.parse(req.body)
  const account = await db.user.findUnique({ where: { username }, select: { ...publicUser, password: true } })
  if (!account || !(await bcrypt.compare(password, account.password)))
    throw new HttpError(401, 'Incorrect username or password')
  const { id, displayName, avatar, bio } = account
  const user = { id, displayName, avatar, bio, username }
  const refresh = generate()
  grant(res, user, await issue(db, user.id, refresh), refresh)
})
authRouter.post('/refresh', async (req, res) => {
  const token = req.cookies[cookieName]
  if (typeof token !== 'string') throw invalid()
  const refresh = generate()
  // The conditional UPDATE consumes the old hash exactly once, including concurrent requests.
  const [session] = await db.session.updateManyAndReturn({
    where: { tokenHash: digest(token), revokedAt: null, expiresAt: { gt: new Date() } },
    data: { tokenHash: digest(refresh) },
    select: { id: true, expiresAt: true, userId: true },
  })
  if (!session) throw invalid()
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId }, select: publicUser })
  grant(res, user, session, refresh)
})
authRouter.post('/logout', async (req, res) => {
  const token = req.cookies[cookieName]
  const bearer = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const targets: Prisma.SessionWhereInput[] = []
  if (typeof token === 'string') targets.push({ tokenHash: digest(token) })
  if (bearer) {
    try {
      targets.push({ id: (await authenticate(bearer)).sessionId })
    } catch (e) {
      if (!(e instanceof HttpError)) throw e
    }
  }
  if (targets.length) {
    const revoked = await db.session.updateManyAndReturn({
      where: { OR: targets, revokedAt: null },
      data: { revokedAt: new Date() },
      select: { id: true },
    })
    revoked.forEach((s) => revokeSession(s.id))
  }
  res.clearCookie(cookieName, cookieOptions).json({ ok: true })
})
authRouter.get('/sessions', requireAuth, async (req, res) => {
  const { before, limit } = parsePage(req.query)
  const rows = await db.session.findMany({
    where: { userId: req.userId, revokedAt: null, expiresAt: { gt: new Date() }, ...older(before) },
    orderBy: newest,
    take: limit + 1,
    select: { id: true, createdAt: true, expiresAt: true },
  })
  res.json(
    page(
      rows.map((s) => ({ ...s, current: s.id === req.sessionId })),
      limit,
    ),
  )
})
authRouter.delete('/sessions/:id', requireAuth, async (req, res) => {
  const id = req.params.id as string
  const revoked = await db.session.updateMany({
    where: { userId: req.userId, id },
    data: { revokedAt: new Date() },
  })
  if (!revoked.count) throw new HttpError(404, 'Session not found')
  revokeSession(id)
  if (id === req.sessionId) res.clearCookie(cookieName, cookieOptions)
  res.json({ ok: true })
})
