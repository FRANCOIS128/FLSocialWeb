import { pipeline } from 'node:stream/promises'
import type { Media, Prisma } from '@prisma/client'
import { Router } from 'express'
import multer from 'multer'
import sharp from 'sharp'
import { requireAuth } from '../auth.js'
import { logger } from '../config.js'
import { db } from '../db.js'
import { HttpError, idSchema } from '../http.js'
import { maxPixels } from './processor.js'
import { enqueueImage, closeQueue } from './queue.js'
import { getObject, putObject, closeStorage } from './storage.js'

export const mediaRouter = Router()
const maxBytes = 5 * 1024 * 1024
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes + 1, files: 1, fields: 0, parts: 2 },
}).single('file')

function describe(row: Media) {
  const ready = row.status === 'READY'
  const path = `/api/v1/media/${row.id}`
  return {
    id: row.id, status: row.status,
    url: ready ? path + '/image' : null,
    thumbnailUrl: ready ? path + '/thumbnail' : null,
  }
}

async function validate(file: Express.Multer.File | undefined) {
  if (!file) throw new HttpError(400, 'Choose an image')
  if (file.size > maxBytes) throw new HttpError(413, 'Images must be 5 MiB or smaller')
  const supported = ['image/jpeg', 'image/png', 'image/webp']
  const invalid = new HttpError(415, 'Use a single JPEG, PNG or WebP image up to 24 megapixels')
  if (!supported.includes(file.mimetype)) throw invalid
  const metadata = await sharp(file.buffer, { limitInputPixels: maxPixels }).metadata().catch(() => null)
  if (!metadata || (metadata.pages ?? 1) > 1 || `image/${metadata.format}` !== file.mimetype) {
    throw invalid
  }
  return file
}

mediaRouter.post('/media', requireAuth, (req, res, next) => {
  receive(req, res, error => {
    if (!error) return next()
    if (error.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'Images must be 5 MiB or smaller'))
    next(new HttpError(400, 'Upload one file in the file field'))
  })
}, async (req, res) => {
  const file = await validate(req.file)
  const row = await db.media.create({ data: { ownerId: req.userId, mime: file.mimetype } })
  try {
    await putObject(row.id, 'source', file.buffer, file.mimetype)
    await enqueueImage(row.id)
  } catch (error) {
    logger.warn({ id: row.id, type: error instanceof Error ? error.name : 'unknown' }, 'Upload unavailable')
    await db.media.updateMany({
      where: { id: row.id, status: 'PENDING' },
      data: { status: 'FAILED', error: 'Upload failed' },
    })
    throw new HttpError(503, 'Image upload is unavailable. Please try again.')
  }
  res.status(202).json(describe(row))
})

mediaRouter.get('/media/:id', requireAuth, async (req, res) => {
  const item = await db.media.findFirst({
    where: { id: idSchema.parse(req.params.id), ownerId: req.userId, status: { not: 'DELETING' } },
  })
  if (!item) throw new HttpError(404, 'Image not found')
  res.json(describe(item))
})

mediaRouter.get('/media/:id/:variant', async (req, res) => {
  const { variant } = req.params
  const id = idSchema.parse(req.params.id)
  if (variant !== 'image' && variant !== 'thumbnail') throw new HttpError(404, 'Image not found')
  const visible = await db.media.findFirst({
    where: { id, status: 'READY', OR: [{ post: { isNot: null } }, { avatarUser: { isNot: null } }] },
    select: { id: true },
  })
  if (!visible) throw new HttpError(404, 'Image not found')
  const body = await getObject(id, variant).catch(() => {
    throw new HttpError(503, 'Image storage is unavailable')
  })
  res.set('Cross-Origin-Resource-Policy', 'cross-origin')
    .set('Cache-Control', 'public, max-age=60')
    .type('image/webp')
  await pipeline(body, res)
})

export async function attachMedia(tx: Prisma.TransactionClient, userId: string, mediaId: string) {
  await tx.$queryRaw`SELECT id FROM "Media" WHERE id = ${mediaId} AND "ownerId" = ${userId} FOR UPDATE`
  const item = await tx.media.findFirst({
    where: { id: mediaId, ownerId: userId },
    include: { post: { select: { id: true } }, avatarUser: { select: { id: true } } },
  })
  if (!item) throw new HttpError(404, 'Image not found')
  if (item.status !== 'READY') throw new HttpError(409, 'Image is not ready')
  if (item.post || item.avatarUser) throw new HttpError(409, 'Image is already attached')
  return `/api/v1/media/${mediaId}/image`
}

export async function closeMedia() {
  await closeQueue()
  closeStorage()
}
