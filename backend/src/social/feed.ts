import { Prisma, type Post, type User } from '@prisma/client'
import { z } from 'zod'
import { db } from '../db.js'
import { cached } from '../cache.js'
import { HttpError, idSchema, page, parsePage, publicUser } from '../http.js'

type Card = Omit<Post, 'mediaId' | 'authorId'> & {
  author: Pick<User, keyof typeof publicUser>
  likeCount: number
  commentCount: number
  likedByMe: boolean
  bookmarkedByMe: boolean
}

const filters = z.object({
  authorId: idSchema.optional(),
  feed: z.enum(['global', 'following']).default('global'),
  q: z.string().trim().max(100).default(''),
})
export async function getPosts(
  query: unknown,
  viewer?: string,
  mode: 'feed' | 'saved' | 'single' = 'feed',
  postId?: string,
) {
  const { limit, before } = parsePage(query)
  const { authorId, feed, q } = filters.parse(query)
  if ((feed === 'following' || mode === 'saved') && !viewer) throw new HttpError(401, 'Sign in to continue')
  const where: Prisma.Sql[] = []
  if (before) where.push(Prisma.sql`("createdAt",id) < (${before.createdAt},${before.id})`)
  if (postId) where.push(Prisma.sql`id = ${postId}`)
  if (authorId) where.push(Prisma.sql`"authorId" = ${authorId}`)
  if (q) where.push(Prisma.sql`strpos(lower(content), lower(${q})) > 0`)
  if (mode === 'saved')
    where.push(Prisma.sql`id IN (SELECT "postId" FROM "Bookmark" WHERE "userId"=${viewer})`)
  if (feed === 'following')
    where.push(Prisma.sql`"authorId" IN (SELECT "followingId" FROM "Follow" WHERE "followerId"=${viewer})`)

  async function load() {
    // Bound the page before looking up authors or aggregating large relation tables.
    const rows = await db.$queryRaw<Card[]>`
      SELECT p.id,p.content,p."imageUrl",p."createdAt",p."updatedAt",
        json_build_object('id',u.id,'username',u.username,'displayName',u."displayName",'avatar',u.avatar,'bio',u.bio) AS author,
        (SELECT count(*)::int FROM "Like" l WHERE l."postId"=p.id) AS "likeCount",
        (SELECT count(*)::int FROM "Comment" c WHERE c."postId"=p.id) AS "commentCount",
        ${viewer ? Prisma.sql`EXISTS(SELECT 1 FROM "Like" WHERE "postId"=p.id AND "userId"=${viewer})` : Prisma.sql`false`} AS "likedByMe",
        ${viewer ? Prisma.sql`EXISTS(SELECT 1 FROM "Bookmark" WHERE "postId"=p.id AND "userId"=${viewer})` : Prisma.sql`false`} AS "bookmarkedByMe"
      FROM (SELECT * FROM "Post" ${where.length ? Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}` : Prisma.empty}
        ORDER BY "createdAt" DESC,id DESC LIMIT ${limit + 1}) p
      JOIN "User" u ON u.id=p."authorId"
      ORDER BY p."createdAt" DESC,p.id DESC`
    return page(rows, limit)
  }
  return !viewer && !where.length && mode === 'feed' ? cached('feed', String(limit), load) : load()
}
export async function singlePost(id: string, viewer?: string) {
  const { items } = await getPosts({}, viewer, 'single', id)
  if (!items[0]) throw new HttpError(404, 'Post not found')
  return items[0]
}
