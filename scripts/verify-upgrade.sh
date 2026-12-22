#!/usr/bin/env bash
# Exercise the same baseline procedure documented for existing installations.
set -euo pipefail
cd "$(dirname "$0")/.."
db="upgrade_$(date +%s)_$$"
psql_local() {
  docker compose -f compose.test.yaml exec -T db psql -X -v ON_ERROR_STOP=1 -U fltest "$@"
}
psql_local -d flsocial_test -c "CREATE DATABASE $db"
psql_local -d "$db" < backend/prisma/migrations/0001_baseline/migration.sql
psql_local -d "$db" <<'SQL'
INSERT INTO "User"(id,username,password,"displayName",avatar) VALUES ('alice','Alice','synthetic','Alice','/images/profile/profile_1.png');
INSERT INTO "Post"(id,content,"authorId","imageUrl") VALUES ('p1','original','alice','/images/post/post_5.jpeg');
INSERT INTO "Like"(id,"postId","userId") VALUES ('like1','p1','alice');
SQL
cd backend
export DATABASE_URL="postgresql://fltest:local-test-only@127.0.0.1:55432/$db"
cli=node_modules/.bin/prisma
"$cli" migrate resolve --applied 0001_baseline
"$cli" migrate deploy
"$cli" migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
cd ..
psql_local -d "$db" <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "User" u JOIN "Post" p ON p."authorId"=u.id
      JOIN "Like" l ON l."postId"=p.id AND l."userId"=u.id
    WHERE u.password='synthetic' AND u.username='Alice' AND p.content='original'
      AND p."imageUrl"='/images/post/post_5.jpeg' AND l.id='like1' AND p."updatedAt"=p."createdAt"
  ) THEN RAISE EXCEPTION 'The v1 fixture did not survive the upgrade'; END IF;
END $$;
SQL
echo "Verified populated baseline in $db"
