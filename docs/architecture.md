# FLsocial architecture

One Express process owns the API, Socket.IO gateway and access checks. A second process from the same backend image handles image jobs. Both share one schema and one release. Splitting the worker keeps Sharp decoding and retries outside request handling without introducing service-to-service APIs.

## Request boundaries

| Code | Responsibility |
| --- | --- |
| [Browser client](../frontend/src/api.ts) | TanStack Query lists, in-memory authentication, serialized refresh and one retry for the same account |
| [App](../backend/src/app.ts) and [HTTP helpers](../backend/src/http.ts) | Request IDs, exact origins, JSON limits, errors and pagination |
| [Auth](../backend/src/auth.ts) | Credential validation, bcrypt, session state, JWT and cookie exchange |
| [Social](../backend/src/social/) | Ownership, edge mutations, comment threads and bounded feed SQL |
| [Live](../backend/src/live/) | Membership, private conversations, read markers and socket signals |
| [Media](../backend/src/media/) | File checks, upload state, queue, transformations and deletion |
| [Database](../backend/src/db.ts) and [cache](../backend/src/cache.ts) | One Prisma pool per process, timing counters, Redis read-through helper and invalidation |

The routers handle HTTP inputs and status codes. Domain-specific helpers handle multi-step operations. Simple CRUD uses the Prisma client directly. The feed, inbox and row locks use parameterized Prisma SQL. No client supplies SQL fragments or an authenticated user ID.

## Data model

```mermaid
erDiagram
  User ||--o{ Session : owns
  User ||--o{ Post : publishes
  User ||--o{ Comment : writes
  Post ||--o{ Comment : contains
  Comment o|--o{ Comment : replies
  User ||--o{ Like : adds
  Post ||--o{ Like : receives
  User ||--o{ Bookmark : saves
  Post ||--o{ Bookmark : saved
  User ||--o{ Follow : follower
  User ||--o{ Follow : target
  User ||--o{ Notification : receives
  User ||--o{ Notification : triggers
  Post o|--o{ Notification : subject
  Comment o|--o{ Notification : subject
  User ||--o{ ConversationMember : joins
  Conversation ||--|{ ConversationMember : contains
  Conversation ||--o{ Message : records
  User ||--o{ Message : sends
  User ||--o{ Media : uploads
  Media o|--o| User : avatar
  Media o|--o| Post : attachment
```

The [schema](../backend/prisma/schema.prisma) preserves text IDs, legacy relative URLs and case-sensitive usernames. An image can be used only once. The attachment transaction locks the media row before checking both references. A deleted post cascades to its comments, likes, bookmarks and related notifications. Deleting a parent comment sets child parent IDs to null, preserving other people's replies. Orphaned media is collected separately. There is no account-deletion API.

## Authentication and ownership

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant P as PostgreSQL
  B->>A: Register or sign in with X-FLsocial header
  A->>P: Store session and digest of random refresh value
  A-->>B: Access JWT in JSON and HttpOnly refresh cookie
  B->>A: Authorization Bearer access JWT
  A->>P: Check user, session, expiry and revocation
  A-->>B: Protected resource or 401
  B->>A: POST auth/refresh with cookie and header
  A->>P: Update hash where old hash matches and session is active
  alt one row changed
    A-->>B: New access token and rotated cookie
  else stale token
    A-->>B: 401
  end
  B->>A: POST auth/logout
  A->>P: Revoke matching sessions
  A-->>B: Clear cookie and disconnect session sockets
```

- New passwords require 8–64 characters and at most 72 UTF-8 bytes. bcrypt uses cost 12 in development and production. Tests use cost 5 to keep fixtures cheap. Old bcrypt hashes and shorter v1 passwords remain valid at login.
- JWTs carry issuer, audience, user and session IDs and expire in 15 minutes. A session lookup per authenticated request buys immediate revocation for subsequent requests. The 30-day refresh lifetime is absolute. Only the digest of a 48-byte random value is persisted. Rotation is an atomic conditional update. Stale tokens are rejected without revoking a winning concurrent refresh. There is no reuse-detection history.
- The React client drops its query cache when the account changes. Web Locks serialize refresh across tabs when available. The credential stays in an HttpOnly host cookie scoped to the authentication path. The access token lives in memory. Browser writes to authentication endpoints need a custom header. The API rejects unlisted origins and allows credentialed preflights only from configured origins. Use TLS and same-site hosts for deployment.
- A shared registration and login limiter allows 50 attempts per IP per 15 minutes per API process. Configure proxy hops only behind a trusted proxy that replaces forwarded headers. This is a single-instance design.
- Post and comment updates and deletes include the owner in the database predicate. An absent or foreign target yields 404. The actor of a like, follow, comment or message always comes from the checked session. Conversation membership is checked on the server. Socket names are private to server code.

## Concurrency and pagination

```mermaid
flowchart LR
  A[PUT like] --> B[Insert unique post and user pair]
  B -->|New edge| C[Insert notification for another author]
  B -->|Already present| D[Read count]
  C --> D
  D --> E[Commit]
  E -->|Changed| F[Invalidate feed and signal recipient]
```

A retry of PUT means the edge should exist. A retry of DELETE means it should be absent. Composite keys and conflict-skipping inserts let concurrent attempts converge. Deletions use a predicate matching both sides. The API emits once for each new edge. Counts reflect the statement snapshot and can change after another transaction commits. Opposing writes settle in database execution order. Unlike followed by a fresh like is a new activity.

A feed cursor encodes the last visible timestamp and ID. The next query compares the pair lexicographically and reads one extra row to decide whether to issue another cursor. Inserts ahead of the cursor cannot displace older rows. Removing the boundary row does not break the next page. This is a moving feed, without a long-lived transaction across HTTP requests. User lists use account creation time, bookmarks use post publication time and inboxes use last activity. Search uses literal substring matching, which can scan many rows. Add full-text or trigram indexes only after measuring representative search traffic.

## Read path and cache

1. A public, unfiltered first page can reuse the 30-second Redis entry for its requested limit. Authenticated feeds, searches, following, bookmarks and later pages bypass shared caching.
2. Public profile fields and aggregate counts are cached by account ID. The viewer-specific follow edge is always read separately. Tokens, messages, contacts and per-viewer flags never enter a shared payload.
3. A miss coalesces concurrent loaders in one API process. The SQL bounds posts before counting likes and comments and checking viewer edges. On the indexed schema a single database statement supplies the page. The author and all flags come from that statement.
4. Successful writes advance the relevant generation counters. A late loader can fill only its original generation. Edits invalidate the embedded author fields in the global feed. Like and comment changes invalidate counts. Follow changes invalidate both profiles. Bookmark changes need no public invalidation.
5. A Redis read failure falls back to PostgreSQL. If an invalidation fails, stale public values may remain for the rest of the TTL after recovery. The database stays authoritative. Uploads need a functioning queue. Readiness checks the database and reports cache state, so a cache outage does not take the public API offline.

The [worker and socket guide](async.md) covers replay, ordering, sweep windows and process limits. The [benchmark report](../benchmarks/) records the cost of these decisions.
