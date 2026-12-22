-- Only for a fresh, isolated benchmark database. Compatible with the v1 schema.
\set ON_ERROR_STOP on
BEGIN;
CREATE EXTENSION pg_stat_statements;
INSERT INTO "User" (id, username, password, "displayName", avatar, bio, "createdAt")
SELECT 'user_' || u, 'tester_' || u, :'password', 'Reader ' || u,
       '/images/profile/profile_' || (u % 12 + 1) || '.png', 'Synthetic benchmark account',
       timestamp '2024-01-01' + u * interval '1 second'
FROM generate_series(1, 10000) u;

INSERT INTO "Post" (id, "authorId", content, "createdAt")
SELECT 'post_' || p, 'user_' || ((p * 7297) % 10000 + 1),
       'Synthetic post ' || p || ' about ' || (ARRAY['cycling','coffee','hiking','art'])[p % 4 + 1],
       timestamp '2025-01-01' + p * interval '1 second'
FROM generate_series(1, 100000) p;

INSERT INTO "Like" (id, "postId", "userId", "createdAt")
SELECT 'like_' || p || '_' || n, 'post_' || p,
       'user_' || ((p * 7297 + n * 2731) % 10000 + 1),
       timestamp '2025-01-01' + (p + n) * interval '1 second'
FROM generate_series(1, 100000) p CROSS JOIN generate_series(1, 5) n;
COMMIT;
VACUUM ANALYZE;
SELECT (SELECT count(*) FROM "User") AS users, (SELECT count(*) FROM "Post") AS posts,
       (SELECT count(*) FROM "Like") AS likes;
