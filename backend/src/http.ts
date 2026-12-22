import type { ErrorRequestHandler } from 'express'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { logger } from './config.js'

declare module 'express-serve-static-core' {
  interface Request {
    userId: string
    sessionId: string
    requestId: string
  }
}

export const publicUser = { id: true, username: true, displayName: true, avatar: true, bio: true } as const
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const cursorSchema = z.object({ createdAt: z.string().datetime(), id: idSchema })
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(512).optional(),
})
export function parsePage(query: unknown) {
  const { limit, cursor } = pagination.parse(query)
  if (!cursor) return { limit, before: undefined }
  try {
    const decoded = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()))
    return { limit, before: { id: decoded.id, createdAt: new Date(decoded.createdAt) } }
  } catch {
    throw new HttpError(400, 'Invalid cursor')
  }
}
type Point = { id: string; createdAt: Date }
export function older(before?: Point) {
  if (before)
    return {
      OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }],
    }
  return {}
}
export const newest = [{ createdAt: 'desc' as const }, { id: 'desc' as const }]
export function page<T extends Point>(rows: T[], limit: number) {
  const items = rows.slice(0, limit)
  const last = items.at(-1)
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(JSON.stringify({ id: last.id, createdAt: last.createdAt })).toString('base64url')
      : null
  return { items, nextCursor }
}
export const errors: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err)
    return
  }
  let status = 500,
    message = 'Something went wrong'
  if (err instanceof HttpError) {
    status = err.status
    message = err.message
  } else if (err instanceof z.ZodError) {
    status = 400
    message = err.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ')
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      status = 409
      message = 'Already exists'
    }
    if (['P2025', 'P2003'].includes(err.code)) {
      status = 404
      message = 'Resource not found'
    }
  } else if (err?.status === 413) {
    status = 413
    message = 'Request too large'
  } else if (err?.status === 400 || err instanceof URIError) {
    status = 400
    message = 'Malformed request'
  }
  if (status >= 500)
    logger.error({ requestId: req.requestId, name: err?.name, code: err?.code }, 'Request failed')
  res.status(status).json({ message, requestId: req.requestId })
}
