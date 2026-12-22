import { afterAll, beforeAll, expect, it } from 'vitest'
import request from 'supertest'
import sharp from 'sharp'
import { app } from '../src/app.js'
import { db } from '../src/db.js'
import { closeMedia } from '../src/media/index.js'
import { enqueueImage, mediaQueue } from '../src/media/queue.js'
import { getObject, putObject } from '../src/media/storage.js'
import { collectOrphan, startWorker } from '../src/media/processor.js'
import { header, register } from './helpers.js'

const api = request(app)
const media = '/api/v1/media'
const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#4944bb' } })
  .png().toBuffer()
let worker: Awaited<ReturnType<typeof startWorker>>
let owner: Awaited<ReturnType<typeof register>>
let other: Awaited<ReturnType<typeof register>>

beforeAll(async () => {
  worker = await startWorker()
  owner = await register()
  other = await register()
})

afterAll(async () => {
  await worker?.close()
  await closeMedia()
})

function upload(data: Buffer, filename = 'campus.png') {
  return api.post(media).set(header(owner.accessToken)).attach('file', data, filename)
}

async function awaitStatus(id: string, status: string) {
  await expect.poll(async () => {
    const { body } = await api.get(`${media}/${id}`).set(header(owner.accessToken)).expect(200)
    return body.status
  }, { timeout: 10000 }).toBe(status)
}

it('rejects anonymous uploads, spoofed MIME, excess bytes, unsupported formats and missing files', async () => {
  await api.post(media).attach('file', png, 'photo.png').expect(401)
  await api.post(media).set(header(owner.accessToken)).expect(400)
  await upload(Buffer.from('<svg></svg>')).expect(415)
  await upload(png, 'campus.jpg').expect(415)
  await upload(png, 'campus.gif').expect(415)
  await upload(Buffer.alloc(5 * 1024 ** 2 + 1)).expect(413)
  expect(await db.media.count({ where: { ownerId: owner.user.id } })).toBe(0)
})

it('publishes only attached derivatives, checks ownership and collects deleted post files', async () => {
  const { body } = await upload(png).expect(202)
  const { id } = body
  expect(body).toMatchObject({ status: 'PENDING', url: null, thumbnailUrl: null })
  await api.get(`${media}/${id}`).set(header(other.accessToken)).expect(404)
  await awaitStatus(id, 'READY')
  const { body: result } = await api.get(`${media}/${id}`).set(header(owner.accessToken)).expect(200)
  await api.get(result.url).expect(404)
  await api.get(`${media}/${id}/source`).expect(404)
  await api.post('/api/v1/posts').set(header(other.accessToken)).send({ mediaId: id }).expect(404)
  const { body: post } = await api.post('/api/v1/posts').set(header(owner.accessToken))
    .send({ mediaId: id, content: 'Library' }).expect(201)
  expect(post.imageUrl).toBe(result.url)
  for (const [url, width] of [[result.url, 1600], [result.thumbnailUrl, 320]] as const) {
    const response = await api.get(url).expect('Content-Type', /image\/webp/).expect(200)
    expect(await sharp(response.body).metadata()).toMatchObject({ width, format: 'webp' })
  }
  await expect(getObject(id, 'source')).rejects.toMatchObject({ name: 'NoSuchKey' })
  await api.patch('/api/v1/me').set(header(owner.accessToken)).send({ avatarMediaId: id }).expect(409)
  await db.media.update({ where: { id }, data: { updatedAt: new Date(0) } })
  await collectOrphan(id)
  await api.get(result.url).expect(200)
  await api.delete(`/api/v1/posts/${post.id}`).set(header(owner.accessToken)).expect(200)
  await api.get(result.url).expect(404)
  await collectOrphan(id)
  expect(await db.media.findUnique({ where: { id } })).toBeNull()
  await expect(getObject(id, 'image')).rejects.toMatchObject({ name: 'NoSuchKey' })
  await expect(getObject(id, 'thumbnail')).rejects.toMatchObject({ name: 'NoSuchKey' })
}, 20000)

it('retries a missing source, accepts only one concurrent attachment and ignores a replay', async () => {
  const item = await db.media.create({ data: { ownerId: owner.user.id, mime: 'image/png' } })
  const job = await enqueueImage(item.id)
  await expect.poll(async () => (await mediaQueue().getJob(job.id!))?.attemptsMade, { timeout: 4000 })
    .toBeGreaterThan(0)
  await putObject(item.id, 'source', png, 'image/png')
  await awaitStatus(item.id, 'READY')
  const replay = await mediaQueue().add('image', { id: item.id })
  await expect.poll(() => replay.getState()).toBe('completed')
  const responses = await Promise.all([0, 1].map(() =>
    api.patch('/api/v1/me').set(header(owner.accessToken)).send({ avatarMediaId: item.id })))
  expect(responses.map(r => r.status).sort()).toEqual([200, 409])
  const user = await db.user.findUniqueOrThrow({ where: { id: owner.user.id } })
  expect(user.avatarMediaId).toBe(item.id)
  await api.get(user.avatar).expect(200)
}, 20000)

it('reports failure after retries and retains the failed job for inspection', async () => {
  const item = await db.media.create({ data: { ownerId: owner.user.id, mime: 'image/png' } })
  const job = await enqueueImage(item.id)
  await awaitStatus(item.id, 'FAILED')
  await expect.poll(() => job.getState()).toBe('failed')
  const failed = await mediaQueue().getJob(job.id!)
  expect(failed?.attemptsMade).toBe(3)
  await api.patch('/api/v1/me').set(header(owner.accessToken)).send({ avatarMediaId: item.id }).expect(409)
  await collectOrphan(item.id)
  expect(await db.media.findUnique({ where: { id: item.id } })).not.toBeNull()
}, 20000)

it('resumes an interrupted deletion without making its draft publicly visible', async () => {
  const item = await db.media.create({
    data: { ownerId: owner.user.id, mime: 'image/png', status: 'DELETING' },
  })
  await putObject(item.id, 'source', png, 'image/png')
  await api.get(`${media}/${item.id}`).set(header(owner.accessToken)).expect(404)
  await api.get(`${media}/${item.id}/image`).expect(404)
  await collectOrphan(item.id)
  await collectOrphan(item.id)
  await expect(getObject(item.id, 'source')).rejects.toMatchObject({ name: 'NoSuchKey' })
  expect(await db.media.findUnique({ where: { id: item.id } })).toBeNull()
})
