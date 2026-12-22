import { Router } from 'express'
import { z } from 'zod'
import { db } from '../db.js'
import { requireAuth } from '../auth.js'
import { HttpError, idSchema, newest, older, page, parsePage, publicUser } from '../http.js'
import { invalidate } from '../cache.js'
import { notify } from '../live/socket.js'

export const comments = Router()
const edit = z.object({ content: z.string().trim().min(1).max(500) }).strict()
const create = edit.extend({ parentId: idSchema.nullish() })
const fields = {
  id: true,
  postId: true,
  parentId: true,
  content: true,
  createdAt: true,
  author: { select: publicUser },
} as const
comments.get('/posts/:id/comments', async (req, res) => {
  const postId = idSchema.parse(req.params.id)
  const { limit, before } = parsePage(req.query)
  const rows = await db.comment.findMany({
    where: { postId, ...older(before) },
    orderBy: newest,
    take: limit + 1,
    select: fields,
  })
  res.json(page(rows, limit))
})
comments.post('/posts/:id/comments', requireAuth, async (req, res) => {
  const postId = idSchema.parse(req.params.id),
    authorId = req.userId
  const { parentId, content } = create.parse(req.body)
  const { comment, recipients } = await db.$transaction(async (tx) => {
    const post = await tx.post.findUniqueOrThrow({ where: { id: postId }, select: { authorId: true } })
    const recipients = new Set([post.authorId])
    if (parentId) {
      const parent = await tx.comment.findFirst({
        where: { id: parentId, postId },
        select: { authorId: true },
      })
      if (!parent) throw new HttpError(400, 'Reply to a comment on this post')
      recipients.add(parent.authorId)
    }
    recipients.delete(authorId)
    const comment = await tx.comment.create({ data: { content, postId, authorId, parentId }, select: fields })
    if (recipients.size)
      await tx.notification.createMany({
        data: [...recipients].map((userId) => ({
          userId,
          actorId: authorId,
          type: 'COMMENT',
          postId,
          commentId: comment.id,
        })),
      })
    return { comment, recipients }
  })
  await invalidate('feed')
  recipients.forEach((userId) => notify(userId))
  res.status(201).json(comment)
})
comments.patch('/comments/:id', requireAuth, async (req, res) => {
  const where = { id: idSchema.parse(req.params.id), authorId: req.userId }
  res.json(await db.comment.update({ where, data: edit.parse(req.body), select: fields }))
})
comments.delete('/comments/:id', requireAuth, async (req, res) => {
  const where = { id: idSchema.parse(req.params.id), authorId: req.userId }
  await db.comment.delete({ where, select: { id: true } })
  await invalidate('feed')
  res.json({ ok: true })
})
