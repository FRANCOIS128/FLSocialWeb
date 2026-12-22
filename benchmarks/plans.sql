-- Literal parameters for EXPLAIN. Mirrors the first page of anonymous GET /posts?limit=50.
\echo 'Global feed (one lookahead row)'
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT p.id, p.content, p."imageUrl", p."createdAt", p."updatedAt",
       json_build_object('id',u.id,'username',u.username,'displayName',u."displayName",
                         'avatar',u.avatar,'bio',u.bio) AS author,
       (SELECT count(*)::int FROM "Like" l WHERE l."postId"=p.id) AS "likeCount",
       (SELECT count(*)::int FROM "Comment" c WHERE c."postId"=p.id) AS "commentCount",
       false AS "likedByMe", false AS "bookmarkedByMe"
FROM (SELECT * FROM "Post" ORDER BY "createdAt" DESC, id DESC LIMIT 51) p
JOIN "User" u ON u.id=p."authorId"
ORDER BY p."createdAt" DESC, p.id DESC;

\echo 'Control: v1 data only, revised query without comments'
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT p.id, p.content, p."imageUrl", p."createdAt",
       json_build_object('id',u.id,'username',u.username,'displayName',u."displayName",
                         'avatar',u.avatar) AS author,
       (SELECT count(*)::int FROM "Like" l WHERE l."postId"=p.id) AS "likeCount",
       false AS "likedByMe"
FROM (SELECT * FROM "Post" ORDER BY "createdAt" DESC, id DESC LIMIT 50) p
JOIN "User" u ON u.id=p."authorId"
ORDER BY p."createdAt" DESC, p.id DESC;

\echo 'Comment page'
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT * FROM "Comment"
WHERE "postId"='post_100000'
ORDER BY "createdAt" DESC, id DESC LIMIT 51;

\echo 'Profile post page'
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT * FROM "Post"
WHERE "authorId"='user_1'
ORDER BY "createdAt" DESC, id DESC LIMIT 51;

\echo 'Following feed candidate selection'
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT * FROM "Post" p
WHERE p."authorId" IN (SELECT "followingId" FROM "Follow" WHERE "followerId"='user_1')
ORDER BY p."createdAt" DESC, p.id DESC LIMIT 51;

\echo 'Public profile counts'
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT u.id, u.username, u."displayName", u.avatar, u.bio,
       (SELECT count(*)::int FROM "Post" WHERE "authorId"=u.id) AS "postCount",
       (SELECT count(*)::int FROM "Follow" WHERE "followingId"=u.id) AS "followerCount",
       (SELECT count(*)::int FROM "Follow" WHERE "followerId"=u.id) AS "followingCount"
FROM "User" u WHERE u.id='user_1';
