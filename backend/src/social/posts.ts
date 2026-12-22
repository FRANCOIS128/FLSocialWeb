import { Router } from 'express'
import { z } from 'zod'
import { db } from '../db.js'
import { requireAuth, optionalAuth } from '../auth.js'
import { HttpError, idSchema } from '../http.js'
import { invalidate } from '../cache.js'
import { notify } from '../live/socket.js'
import { attachMedia } from '../media/index.js'
import { getPosts, singlePost } from './feed.js'

export const posts = Router()
const content = z.string().trim().max(500)
export const newPost = z
  .object({ content: content.default(''), mediaId: idSchema.optional() })
  .strict()
  .refine((v) => v.content || v.mediaId, 'Write something or attach an image')
const selectId = { id: true }

posts.get('/posts', optionalAuth, async (req, res) => {
  res.json(await getPosts(req.query, req.userId))
})
posts.get('/bookmarks', requireAuth, async (req, res) => {
  res.json(await getPosts(req.query, req.userId, 'saved'))
})
posts.get('/posts/:id', optionalAuth, async (req, res) => {
  res.json(await singlePost(idSchema.parse(req.params.id), req.userId))
})
posts.post('/posts', requireAuth, async (req, res) => {
  const { content, mediaId } = newPost.parse(req.body)
  const { id } = await db.$transaction(async (tx) => {
    const imageUrl = mediaId ? await attachMedia(tx, req.userId, mediaId) : null
    return tx.post.create({ data: { content, imageUrl, mediaId, authorId: req.userId }, select: selectId })
  })
  await invalidate('feed', 'profile:' + req.userId)
  res.status(201).json(await singlePost(id, req.userId))
})
posts.patch('/posts/:id', requireAuth, async (req, res) => {
  const id = idSchema.parse(req.params.id)
  const data = z.object({ content }).strict().parse(req.body)
  const where = { id, authorId: req.userId }
  if (!data.content && !(await db.post.findFirst({ where, select: { imageUrl: true } }))?.imageUrl)
    throw new HttpError(400, 'Write something or attach an image')
  await db.post.update({ where, data, select: selectId })
  await invalidate('feed')
  res.json(await singlePost(id, req.userId))
})
posts.delete('/posts/:id', requireAuth, async (req, res) => {
  const id = idSchema.parse(req.params.id)
  await db.post.delete({ where: { id, authorId: req.userId }, select: selectId })
  await invalidate('feed', 'profile:' + req.userId)
  res.json({ ok: true })
})

posts
  .route('/posts/:id/like')
  .put(requireAuth, async (req, res) => {
    const postId = idSchema.parse(req.params.id),
      userId = req.userId
    const { changed, recipient, likeCount } = await db.$transaction(async (tx) => {
      const { count } = await tx.like.createMany({ data: [{ postId, userId }], skipDuplicates: true })
      let recipient: string | undefined
      if (count) {
        const { authorId } = await tx.post.findUniqueOrThrow({
          where: { id: postId },
          select: { authorId: true },
        })
        if (authorId !== userId) {
          recipient = authorId
          await tx.notification.create({ data: { userId: recipient, actorId: userId, type: 'LIKE', postId } })
        }
      }
      return { changed: count, recipient, likeCount: await tx.like.count({ where: { postId } }) }
    })
    if (changed) await invalidate('feed')
    if (recipient) notify(recipient)
    res.json({ likedByMe: true, likeCount })
  })
  .delete(requireAuth, async (req, res) => {
    const postId = idSchema.parse(req.params.id)
    const { count } = await db.like.deleteMany({ where: { postId, userId: req.userId } })
    if (count) await invalidate('feed')
    res.json({ likedByMe: false, likeCount: await db.like.count({ where: { postId } }) })
  })

posts
  .route('/posts/:id/bookmark')
  .put(requireAuth, async (req, res) => {
    await db.bookmark.createMany({
      data: [{ postId: idSchema.parse(req.params.id), userId: req.userId }],
      skipDuplicates: true,
    })
    res.json({ bookmarkedByMe: true })
  })
  .delete(requireAuth, async (req, res) => {
    await db.bookmark.deleteMany({ where: { postId: idSchema.parse(req.params.id), userId: req.userId } })
    res.json({ bookmarkedByMe: false })
  })
