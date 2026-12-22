import { Router } from 'express'
import { z } from 'zod'
import { db } from '../db.js'
import { requireAuth, optionalAuth } from '../auth.js'
import { HttpError, idSchema, newest, older, page, parsePage, publicUser } from '../http.js'
import { cached, invalidate } from '../cache.js'
import { notify } from '../live/socket.js'
import { attachMedia } from '../media/index.js'

export const users = Router()
const profileEdit = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    bio: z.string().trim().max(300).optional(),
    avatarMediaId: idSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Choose a field to update')

users.get('/me', requireAuth, async (req, res) => {
  res.json(await db.user.findUniqueOrThrow({ where: { id: req.userId }, select: publicUser }))
})
users.patch('/me', requireAuth, async (req, res) => {
  const data = profileEdit.parse(req.body)
  const user = await db.$transaction(async (tx) => {
    const avatar = data.avatarMediaId ? await attachMedia(tx, req.userId, data.avatarMediaId) : undefined
    return tx.user.update({ where: { id: req.userId }, data: { ...data, avatar }, select: publicUser })
  })
  await invalidate('profile:' + user.id, 'feed')
  res.json(user)
})

async function profile(id: string) {
  return cached('profile:' + id, 'public', async () => {
    const rows = await db.$queryRaw<
      {
        id: string
        username: string
        displayName: string
        bio: string | null
        avatar: string
        postCount: number
        followerCount: number
        followingCount: number
      }[]
    >`
      SELECT u.id,u.username,u."displayName",u.avatar,u.bio,
       (SELECT count(*)::int FROM "Post" WHERE "authorId"=u.id) AS "postCount",
       (SELECT count(*)::int FROM "Follow" WHERE "followingId"=u.id) AS "followerCount",
       (SELECT count(*)::int FROM "Follow" WHERE "followerId"=u.id) AS "followingCount"
      FROM "User" u WHERE u.id=${id}`
    if (!rows.length) throw new HttpError(404, 'User not found')
    return rows[0]
  })
}
users.get('/users/:id', optionalAuth, async (req, res) => {
  const id = idSchema.parse(req.params.id)
  const [user, edge] = await Promise.all([
    profile(id),
    req.userId &&
      db.follow.findUnique({
        where: { followerId_followingId: { followerId: req.userId, followingId: id } },
        select: { followerId: true },
      }),
  ])
  res.json({ ...user, followedByMe: Boolean(edge) })
})
for (const list of ['users', 'following', 'followers']) {
  users.get(list === 'users' ? '/users' : '/users/:id/' + list, optionalAuth, async (req, res) => {
    const { limit, before } = parsePage(req.query)
    const q = z
      .string()
      .trim()
      .max(100)
      .default('')
      .parse(req.query.q)
      .replace(/[\\_%]/g, '\\$&')
    const id = list === 'users' ? undefined : idSchema.parse(req.params.id)
    const search = { contains: q, mode: 'insensitive' as const }
    const rows = await db.user.findMany({
      where: {
        AND: [
          older(before),
          q ? { OR: [{ username: search }, { displayName: search }] } : {},
          list === 'following'
            ? { followers: { some: { followerId: id } } }
            : list === 'followers'
              ? { following: { some: { followingId: id } } }
              : {},
        ],
      },
      orderBy: newest,
      take: limit + 1,
      select: {
        ...publicUser,
        createdAt: true,
        followers: req.userId ? { where: { followerId: req.userId }, select: { followerId: true } } : false,
      },
    })
    res.json(
      page(
        rows.map(({ followers, ...row }) => ({ ...row, followedByMe: Boolean(followers?.length) })),
        limit,
      ),
    )
  })
}
users
  .route('/users/:id/follow')
  .put(requireAuth, async (req, res) => {
    const followingId = idSchema.parse(req.params.id),
      followerId = req.userId
    if (followingId === followerId) throw new HttpError(400, 'You cannot follow yourself')
    const changed = await db.$transaction(async (tx) => {
      const { count } = await tx.follow.createMany({
        data: [{ followingId, followerId }],
        skipDuplicates: true,
      })
      if (count)
        await tx.notification.create({ data: { userId: followingId, actorId: followerId, type: 'FOLLOW' } })
      return count
    })
    if (changed) {
      await invalidate('profile:' + followingId, 'profile:' + followerId)
      notify(followingId)
    }
    res.json({ followedByMe: true })
  })
  .delete(requireAuth, async (req, res) => {
    const followingId = idSchema.parse(req.params.id),
      followerId = req.userId
    const { count } = await db.follow.deleteMany({ where: { followingId, followerId } })
    if (count) await invalidate('profile:' + followingId, 'profile:' + followerId)
    res.json({ followedByMe: false })
  })
