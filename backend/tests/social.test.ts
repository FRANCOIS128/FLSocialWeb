import request from 'supertest'
import { it, expect } from 'vitest'
import { app } from '../src/app.js'
import { db, database } from '../src/db.js'
import { cache, redis } from '../src/cache.js'
import { header, register } from './helpers.js'

const api = request(app)
const root = '/api/v1',
  posts = root + '/posts',
  users = root + '/users'
const publish = async (token: string, content: string) =>
  (await api.post(posts).set(header(token)).send({ content }).expect(201)).body
const repeat = (operation: () => PromiseLike<unknown>) => Promise.all(Array.from({ length: 10 }, operation))

it('protects posts and replies, validates parents and keeps surviving replies when a comment is removed', async () => {
  const a = await register(),
    b = await register()
  const own = header(a.accessToken),
    other = header(b.accessToken)
  await api.post(posts).send({ content: 'test' }).expect(401)
  await api.post(posts).set(own).send({ content: ' ' }).expect(400)
  const post = await publish(a.accessToken, 'Testing ownership')
  const path = posts + '/' + post.id
  await api.patch(path).set(other).send({ content: 'changed' }).expect(404)
  await api.delete(path).set(other).expect(404)
  await api.patch(path).set(own).send({ content: 'edited' }).expect(200)
  const updated = await api.get(path).expect(200)
  expect(updated.body).toMatchObject({ content: 'edited', author: { id: a.user.id }, commentCount: 0 })
  const comments = path + '/comments'
  const first = await api.post(comments).set(other).send({ content: 'Hello' }).expect(201)
  const parentId = first.body.id
  const aside = await publish(a.accessToken, 'Other thread')
  await api
    .post(posts + '/' + aside.id + '/comments')
    .set(own)
    .send({ content: 'wrong', parentId })
    .expect(400)
  await api.post(comments).set(own).send({ content: 'Reply', parentId }).expect(201)
  const commentPath = root + '/comments/' + parentId
  await api.patch(commentPath).set(own).send({ content: 'No' }).expect(404)
  await api.patch(commentPath).set(other).send({ content: 'Edited comment' }).expect(200)
  const thread = await api.get(comments).expect(200)
  expect(thread.body.items[0].parentId).toBe(parentId)
  expect(thread.body.items[1].content).toBe('Edited comment')
  await api.delete(commentPath).set(own).expect(404)
  await api.delete(commentPath).set(other).expect(200)
  const after = await api.get(comments).expect(200)
  expect(after.body.items[0].parentId).toBeNull()
  expect((await api.get(path)).body.commentCount).toBe(1)
  await api.delete(path).set(own).expect(200)
  await api.get(path).expect(404)
  expect(await db.comment.count({ where: { postId: post.id } })).toBe(0)
})

it('handles concurrent likes, follows and bookmarks with one edge and one notification per change', async () => {
  const a = await register(),
    b = await register()
  const own = header(a.accessToken),
    other = header(b.accessToken)
  const post = await publish(a.accessToken, 'Check the edges')
  const path = posts + '/' + post.id
  const profile = users + '/' + a.user.id
  const edges = [path + '/like', path + '/bookmark', profile + '/follow']
  expect((await api.get(profile)).body.followerCount).toBe(0)
  await api
    .put(profile + '/follow')
    .set(own)
    .expect(400)
  await api
    .put(posts + '/missing/like')
    .set(own)
    .expect(404)
  for (const edge of edges) await repeat(() => api.put(edge).set(other).expect(200))
  expect(await db.notification.count({ where: { userId: a.user.id, actorId: b.user.id } })).toBe(2)
  expect((await api.get(profile).set(other)).body).toMatchObject({ followedByMe: true, followerCount: 1 })
  expect((await api.get(profile).set(own)).body.followedByMe).toBe(false)
  expect((await api.get(profile + '/followers').set(own)).body.items[0].id).toBe(b.user.id)
  expect((await api.get(users + '/' + b.user.id + '/following').set(other)).body.items[0].id).toBe(a.user.id)
  expect((await api.get(root + '/bookmarks').set(other)).body.items[0]).toMatchObject({
    id: post.id,
    likedByMe: true,
    bookmarkedByMe: true,
    likeCount: 1,
  })
  expect((await api.get(posts + '?feed=following').set(other)).body.items[0].id).toBe(post.id)
  await api.get(posts + '?feed=following').expect(401)
  expect((await api.get(path)).body).toMatchObject({ likedByMe: false, bookmarkedByMe: false, likeCount: 1 })
  for (const edge of edges) await repeat(() => api.delete(edge).set(other).expect(200))
  expect((await api.get(profile)).body.followerCount).toBe(0)
  expect((await api.get(path)).body.likeCount).toBe(0)
  expect((await api.get(root + '/bookmarks').set(other)).body.items).toEqual([])
})
it('pages through more than 50 equal timestamps after deletion and insertion, using one feed query per page', async () => {
  const { user, accessToken } = await register()
  const createdAt = new Date('2025-02-03T08:12:00Z')
  await db.post.createMany({
    data: Array.from({ length: 54 }, (_, i) => ({
      authorId: user.id,
      id: user.id + '_' + String(i).padStart(2, '0'),
      content: 'A view ' + i,
      createdAt,
    })),
  })
  const before = database.queries
  const first = await api.get(posts).query({ authorId: user.id, limit: 50 }).expect(200)
  expect(database.queries - before).toBe(1)
  expect(first.body.items).toHaveLength(50)
  await api
    .delete(posts + '/' + first.body.items[49].id)
    .set(header(accessToken))
    .expect(200)
  await publish(accessToken, 'Inserted later')
  const next = await api.get(posts).query({ authorId: user.id, cursor: first.body.nextCursor }).expect(200)
  expect(next.body.items.map((p: { content: string }) => p.content)).toEqual([
    'A view 3',
    'A view 2',
    'A view 1',
    'A view 0',
  ])
  expect(next.body.nextCursor).toBeNull()
  expect((await api.get(posts).query({ authorId: user.id, q: 'ViEw 53' })).body.items).toHaveLength(1)
  await api.get(posts + '?cursor=bad').expect(400)
})
it('refreshes public caches after writes, isolates viewer state and falls back with Redis disconnected', async () => {
  const { user, accessToken } = await register()
  const own = header(accessToken),
    path = users + '/' + user.id
  await api.get(path).expect(200)
  const hits = cache.hits
  await api.get(path).expect(200)
  expect(cache.hits).toBeGreaterThan(hits)
  await api
    .patch(root + '/me')
    .set(own)
    .send({ displayName: 'Alex ' + user.username, bio: 'Photographer' })
    .expect(200)
  expect((await api.get(path)).body.bio).toBe('Photographer')
  const search = await api
    .get(users)
    .query({ q: 'Alex ' + user.username })
    .expect(200)
  expect(search.body.items[0].id).toBe(user.id)
  expect(search.text).not.toContain('password')
  await api.get(posts).expect(200)
  const post = await publish(accessToken, 'Read after write')
  expect((await api.get(posts)).body.items[0].id).toBe(post.id)
  await api
    .put(posts + '/' + post.id + '/like')
    .set(own)
    .expect(200)
  expect((await api.get(posts)).body.items[0]).toMatchObject({ likedByMe: false, likeCount: 1 })
  expect((await api.get(posts).set(own)).body.items[0].likedByMe).toBe(true)
  const errors = cache.errors
  redis.disconnect()
  try {
    await api.get(path).expect(200)
    await api.get(posts).expect(200)
    expect(cache.errors).toBeGreaterThan(errors)
  } finally {
    if (redis.status === 'end') await redis.connect()
  }
})
