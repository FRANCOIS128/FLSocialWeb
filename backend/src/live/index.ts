import { Router } from 'express'
import { z } from 'zod'
import { db } from '../db.js'
import { HttpError, parsePage, page, publicUser, older, newest, idSchema } from '../http.js'
import { checkMember, inbox, messageFields, openConversation, sendMessage } from './conversations.js'
import { messageSent, notify, updateUnread } from './socket.js'

export { notify, revokeSession, startLive, stopLive } from './socket.js'

export const liveRouter = Router()
liveRouter.get('/unread', async (req, res) => {
  const userId = req.userId
  const [notifications, messages] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    db.message.count({ where: {
      senderId: { not: userId }, readAt: null, conversation: { members: { some: { userId } } },
    } }),
  ])
  res.json({ notifications, messages })
})

liveRouter.get('/notifications', async (req, res) => {
  const { limit, before } = parsePage(req.query)
  const rows = await db.notification.findMany({
    where: { userId: req.userId, ...older(before) },
    orderBy: newest, take: limit + 1,
    select: { id: true, actor: { select: publicUser }, type: true, postId: true, readAt: true, createdAt: true },
  })
  res.json(page(rows, limit))
})

liveRouter.put('/notifications/read', async (req, res) => {
  const { count } = await db.notification.updateMany({
    where: { userId: req.userId, readAt: null }, data: { readAt: new Date() },
  })
  if (count) notify(req.userId)
  res.json({ ok: true })
})

liveRouter.put('/notifications/:id/read', async (req, res) => {
  const where = { id: idSchema.parse(req.params.id), userId: req.userId }
  const { count } = await db.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: new Date() } })
  if (count) notify(req.userId)
  else if (!await db.notification.count({ where })) throw new HttpError(404, 'Notification not found')
  res.json({ ok: true })
})

liveRouter.get('/conversations', async (req, res) => {
  const { limit, before } = parsePage(req.query)
  res.json(await inbox(req.userId, limit, before))
})

liveRouter.get('/conversations/:id', async (req, res) => {
  const id = idSchema.parse(req.params.id)
  const { items } = await inbox(req.userId, 1, undefined, id)
  if (!items.length) throw new HttpError(404, 'Conversation not found')
  res.json(items[0])
})

liveRouter.post('/conversations', async (req, res) => {
  const { userId } = z.object({ userId: idSchema }).strict().parse(req.body)
  res.json(await openConversation(req.userId, userId))
})

liveRouter.get('/conversations/:id/messages', async (req, res) => {
  const { limit, before } = parsePage(req.query)
  const conversationId = idSchema.parse(req.params.id)
  await checkMember(req.userId, conversationId)
  const rows = await db.message.findMany({
    where: { conversationId, ...older(before) },
    orderBy: newest, take: limit + 1, select: messageFields,
  })
  res.json(page(rows, limit))
})

const incoming = z.object({
  content: z.string().trim().min(1).max(2000),
  clientId: z.string().max(80).regex(/^[a-zA-Z0-9_-]+$/),
}).strict()

liveRouter.post('/conversations/:id/messages', async (req, res) => {
  const { content, clientId } = incoming.parse(req.body)
  const { message, recipient } = await sendMessage(req.userId, idSchema.parse(req.params.id), content, clientId)
  if (recipient) messageSent(req.userId, recipient)
  res.status(recipient ? 201 : 200).json(message)
})

liveRouter.put('/conversations/:id/read', async (req, res) => {
  const { throughId } = z.object({ throughId: idSchema.optional() }).strict().parse(req.body ?? {})
  const conversationId = idSchema.parse(req.params.id)
  await checkMember(req.userId, conversationId)
  const through = throughId && await db.message.findFirst({
    where: { id: throughId, conversationId }, select: { createdAt: true },
  })
  if (throughId && !through) throw new HttpError(404, 'Message not found')
  const { count } = await db.message.updateMany({
    where: {
      conversationId, readAt: null, senderId: { not: req.userId },
      ...(through && { createdAt: { lte: through.createdAt } }),
    },
    data: { readAt: new Date() },
  })
  if (count) updateUnread(req.userId)
  res.json({ ok: true })
})
