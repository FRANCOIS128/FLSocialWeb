-- v2 extends the exact v1 dataset before running the same public feed workload.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO "Follow" ("followerId", "followingId", "createdAt")
SELECT 'user_' || u, 'user_' || ((u - 1 + n * 2671) % 10000 + 1),
       timestamp '2025-02-01' + (u + n) * interval '1 second'
FROM generate_series(1, 10000) u CROSS JOIN generate_series(1, 10) n;

INSERT INTO "Comment" (id, "postId", "authorId", content, "createdAt", "updatedAt")
SELECT 'comment_' || c, 'post_' || ((c - 1) % 1000 + 99001), 'user_' || ((c * 13) % 10000 + 1),
       'Sample comment ' || c, ts, ts
FROM generate_series(1, 100000) c, LATERAL (SELECT timestamp '2025-02-01' + c * interval '1 second' AS ts) t;
COMMIT;
VACUUM ANALYZE;
SELECT (SELECT count(*) FROM "Follow") AS follows, (SELECT count(*) FROM "Comment") AS comments;
