import { Worker } from 'bullmq'
import sharp from 'sharp'
import { db } from '../db.js'
import { logger } from '../config.js'
import { mediaQueue, queueName, connection } from './queue.js'
import { deleteObject, getObject, prepareStorage, putObject } from './storage.js'

export const maxPixels = 24_000_000
const day = 86_400_000

async function render(id: string, variant: 'image' | 'thumbnail', source: Buffer) {
  const size = variant === 'image' ? 1600 : 320
  const data = await sharp(source, { limitInputPixels: maxPixels })
    .rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: variant === 'image' ? 82 : 75 })
    .toBuffer()
  await putObject(id, variant, data, 'image/webp')
}

async function processImage(id: string) {
  // A job can be delivered after a long outage. Renew its age atomically before
  // rendering so the orphan sweep cannot claim it while S3 writes are in flight.
  const { count } = await db.media.updateMany({
    where: { id, status: 'PENDING' }, data: { updatedAt: new Date() },
  })
  if (count) {
    const source = Buffer.from(await (await getObject(id, 'source')).transformToByteArray())
    // Serialize the two decodes to bound native memory use per worker.
    await render(id, 'image', source)
    await render(id, 'thumbnail', source)
    await db.media.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'READY' } })
  } else if (!await db.media.count({ where: { id, status: 'READY' } })) {
    return
  }
  // Safe to repeat after a crash between publishing the derivatives and deleting the source.
  await deleteObject(id, 'source')
}

const detached = { post: null, avatarUser: null }

// Take the same row lock as attachMedia, then check the references in a fresh statement.
// Never hold a database connection open while waiting for object storage.
export async function collectOrphan(id: string) {
  const claimed = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Media" WHERE id = ${id} FOR UPDATE`
    const row = await tx.media.findFirst({ where: { id, ...detached } })
    if (!row) return false
    if (row.status === 'DELETING') return true
    if (row.updatedAt.getTime() > Date.now() - day) return false
    await tx.media.update({ where: { id }, data: { status: 'DELETING' } })
    return true
  })
  if (!claimed) return
  await Promise.all((['source', 'image', 'thumbnail'] as const).map(kind => deleteObject(id, kind)))
  await db.media.deleteMany({ where: { id, status: 'DELETING' } })
}

async function sweep() {
  const stale = await db.media.findMany({
    where: {
      ...detached,
      OR: [{ status: 'DELETING' }, { updatedAt: { lt: new Date(Date.now() - day) } }],
    },
    orderBy: { updatedAt: 'asc' }, select: { id: true }, take: 100,
  })
  for (const row of stale) await collectOrphan(row.id)
}

export async function startWorker() {
  await prepareStorage()
  await mediaQueue().upsertJobScheduler('orphan-sweep', { every: 15 * 60 * 1000 }, { name: 'sweep' })
  const worker = new Worker(queueName, async job => {
    if (job.name === 'sweep') return sweep()
    const id: string = job.data.id
    try {
      await processImage(id)
    } catch (error) {
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
        await db.media.updateMany({
          where: { id, status: 'PENDING' },
          data: { status: 'FAILED', error: 'Image processing failed' },
        })
      }
      throw error
    }
  }, { connection, concurrency: 2 })
  worker.on('failed', (job, error) => {
    logger.warn({ job: job?.id, attempt: job?.attemptsMade, type: error.name }, 'Media job failed')
  })
  worker.on('error', error => logger.error({ type: error.name }, 'Media worker unavailable'))
  return worker
}
