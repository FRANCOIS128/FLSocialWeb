import { Prisma, type Message, type User } from '@prisma/client'
import { db } from '../db.js'
import { HttpError, page } from '../http.js'

type Cursor = { id: string; createdAt: Date }
type InboxRow = Cursor & {
  peer: Pick<User, 'id' | 'avatar' | 'username' | 'displayName' | 'bio'>
  lastMessage: Omit<Message, 'readAt' | 'createdAt'> & { createdAt: string } | null
  unreadCount: number
}

export async function inbox(userId: string, limit: number, before?: Cursor, id?: string) {
  // Page memberships before looking up the latest message for each thread. A lateral
  // lookup uses the conversation/time index without fetching the full history.
  const rows = await db.$queryRaw<InboxRow[]>`
    WITH threads AS (
      SELECT c.id, c."updatedAt" FROM "ConversationMember" owner
      JOIN "Conversation" c ON c.id = owner."conversationId"
      WHERE owner."userId" = ${userId}
        ${id ? Prisma.sql`AND c.id = ${id}` : Prisma.empty}
        ${before ? Prisma.sql`AND (c."updatedAt", c.id) < (${before.createdAt}, ${before.id})` : Prisma.empty}
      ORDER BY c."updatedAt" DESC, c.id DESC LIMIT ${limit + 1}
    )
    SELECT t.id, t."updatedAt" AS "createdAt",
      json_build_object('id', u.id, 'username', u.username, 'displayName', u."displayName",
        'avatar', u.avatar, 'bio', u.bio) AS peer,
      row_to_json(latest) AS "lastMessage",
      (SELECT count(*)::int FROM "Message" m WHERE m."conversationId" = t.id
        AND m."senderId" <> ${userId} AND m."readAt" IS NULL) AS "unreadCount"
    FROM threads t
    JOIN "ConversationMember" peer ON peer."conversationId" = t.id AND peer."userId" <> ${userId}
    JOIN "User" u ON u.id = peer."userId"
    LEFT JOIN LATERAL (
      SELECT id, "conversationId", "senderId", "clientId", content, "createdAt" AT TIME ZONE 'UTC' AS "createdAt"
      FROM "Message" WHERE "conversationId" = t.id ORDER BY "createdAt" DESC, id DESC LIMIT 1
    ) latest ON true
    ORDER BY t."updatedAt" DESC, t.id DESC
  `
  const result = page(rows, limit)
  return {
    items: result.items.map(({ createdAt, ...row }) => ({ ...row, updatedAt: createdAt })),
    nextCursor: result.nextCursor,
  }
}

export async function openConversation(userId: string, peerId: string) {
  if (userId === peerId) throw new HttpError(400, 'Choose another person')
  const pairKey = JSON.stringify([userId, peerId].sort())
  const { id } = await db.$transaction(async tx => {
    const peer = await tx.user.findUnique({ where: { id: peerId }, select: { id: true } })
    if (!peer) throw new HttpError(404, 'Person not found')
    // Opposite-direction requests race on one unique pair, not on two nested inserts.
    await tx.conversation.createMany({ data: [{ pairKey }], skipDuplicates: true })
    const thread = await tx.conversation.findUniqueOrThrow({ where: { pairKey }, select: { id: true } })
    await tx.conversationMember.createMany({
      data: [userId, peerId].map(userId => ({ userId, conversationId: thread.id })),
      skipDuplicates: true,
    })
    return thread
  })
  return (await inbox(userId, 1, undefined, id)).items[0]
}

export async function checkMember(userId: string, conversationId: string) {
  const member = await db.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
  })
  if (!member) throw new HttpError(404, 'Conversation not found')
}

export const messageFields = {
  id: true, conversationId: true, senderId: true, clientId: true, content: true, createdAt: true,
}

export async function sendMessage(senderId: string, conversationId: string, content: string, clientId: string) {
  return db.$transaction(async tx => {
    // Serialize writes within one thread. Give each message a strictly increasing
    // timestamp, even if two writers arrive in the same millisecond.
    const [thread] = await tx.$queryRaw<{ peerId: string; sentAt: Date }[]>`
      SELECT peer."userId" AS "peerId",
        greatest(clock_timestamp() AT TIME ZONE 'UTC', c."updatedAt" + interval '1 millisecond') AS "sentAt"
      FROM "Conversation" c
      JOIN "ConversationMember" me ON me."conversationId" = c.id AND me."userId" = ${senderId}
      JOIN "ConversationMember" peer ON peer."conversationId" = c.id AND peer."userId" <> ${senderId}
      WHERE c.id = ${conversationId} FOR UPDATE OF c
    `
    if (!thread) throw new HttpError(404, 'Conversation not found')
    const key = { conversationId, senderId, clientId }
    const existing = await tx.message.findUnique({
      where: { conversationId_senderId_clientId: key }, select: messageFields,
    })
    if (existing) {
      if (existing.content !== content) throw new HttpError(409, 'This message ID is already in use')
      return { message: existing, recipient: null }
    }
    const message = await tx.message.create({
      data: { ...key, content, createdAt: thread.sentAt }, select: messageFields,
    })
    await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: message.createdAt } })
    return { message, recipient: thread.peerId }
  })
}
