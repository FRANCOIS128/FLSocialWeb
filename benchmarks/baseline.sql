-- The primary query from the Prisma 6.4.1 query log at fe02c46.
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT p.id, p.content, p."imageUrl", p."createdAt", p."authorId", COALESCE(l.likes, 0)
FROM "Post" p
LEFT JOIN (
  SELECT "postId", COUNT(*) AS likes FROM "Like" GROUP BY "postId"
) l ON p.id = l."postId"
ORDER BY p."createdAt" DESC LIMIT 50 OFFSET 0;
