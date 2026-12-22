# Images, messages and notifications

The API accepts writes over HTTPS. PostgreSQL stores ownership, notification state and message history. Socket.IO provides hints to refresh individual queries. BullMQ handles work that does not need to finish before the HTTP response.

## Image lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Express
    participant P as PostgreSQL
    participant S as S3 or MinIO
    participant Q as Redis / BullMQ
    participant W as Media worker
    B->>A: POST /api/v1/media (multipart)
    A->>A: Check file size, type, pixel count
    A->>P: Create PENDING media owned by caller
    A->>S: Write private source
    A->>Q: Enqueue image with job ID equal to media ID
    A-->>B: 202 and media ID
    Q->>W: Deliver job
    W->>S: Read source, write image and thumbnail
    W->>P: PENDING to READY
    W->>S: Delete source
    B->>A: GET /api/v1/media/:id
    A-->>B: READY, image and thumbnail paths
    B->>A: Create post or change avatar with media ID
    A->>P: Lock media row, check ownership, attach in transaction
    B->>A: GET /api/v1/media/:id/image
    A->>P: Verify visible reference
    A->>S: Read WebP
    A-->>B: Stream WebP
```

- Send one multipart field named `file`. Maximum size is 5 MiB. JPEG, PNG and WebP are accepted up to 24 megapixels. Sharp checks the declared type against the file header. A full decode happens in the worker, so a damaged image may still fail asynchronously.
- The API buffers each bounded file so it can enforce the limits before the object reaches S3. This costs memory under heavy concurrent uploads. A larger service could issue short-lived presigned uploads to a quarantine prefix with separate validation. The current design requires no direct browser access to the bucket.
- Sharp applies orientation, fits inside 1600 × 1600 and 320 × 320 pixels without upscaling, and encodes WebP at quality 82 and 75. No metadata is copied. The worker allows two jobs at a time and renders the two sizes sequentially to limit peak memory.
- Only the owner can read processing status. The browser can preview its local file. Public image and thumbnail routes require a READY row linked to a post or avatar. There is no public source route. Objects are addressed by media ID and variant, never by user-provided filenames. A 60-second public cache lifetime bounds reuse after detachment.
- Attaching and cleanup acquire the same PostgreSQL row lock before checking relationships. A second concurrent attachment sees a conflict. Every 15 minutes the worker considers up to 100 detached rows older than 24 hours and unfinished deletions. It changes the status to DELETING inside a short transaction, deletes objects outside that transaction, then removes the record. Interrupted deletes can be repeated. Replacing an avatar or deleting its post makes the previous media eligible. The age threshold uses the media row's last update, so an old image may be collected on the first sweep after detachment.

### Operations

Start the worker alongside the API with the same database, bucket and Redis settings. The worker checks the bucket on startup and can create it locally. Provision a private bucket separately in production and allow bucket metadata checks and object reads, writes and deletes under `media/`. Prefer an unversioned local bucket. On a versioned production bucket, set a lifecycle policy for noncurrent objects. S3 deletion by key adds a delete marker there.

BullMQ retries processing three times in total with one- and two-second delays. A deterministic object key makes a partial write safe to repeat. After READY, a replay only retries deleting the original. Failed processing is reflected in the media row. Failed jobs are retained in Redis, capped at 500. Worker logs record the job ID, attempt and error class. If a READY job repeatedly fails to delete its original, investigate S3 delete permissions and rerun the failed cleanup before considering the source removed. On SIGTERM or SIGINT the worker drains active jobs before closing the queue and storage client.

The HTTP insert, S3 upload and enqueue are separate operations. A caught enqueue or storage failure records FAILED and returns 503. A process crash in this window or loss of Redis data can strand a PENDING row until the orphan sweep. A user can retry by uploading again. For stronger recovery, add a durable outbox and reconciliation job. Keep Redis persistent and use a no-eviction policy for BullMQ. At higher load, separate the cache and queue onto distinct instances.

## Private conversations

```mermaid
sequenceDiagram
    participant A as Sender
    participant H as Express
    participant P as PostgreSQL
    participant S as Socket.IO
    participant B as Recipient
    B->>S: Connect with access token in auth payload
    S->>P: Verify active session
    S->>S: Join private user and session rooms
    A->>H: POST message with stable clientId
    H->>P: Verify membership and lock thread
    H->>P: Insert once, update thread, commit
    H->>S: Emit message and unread invalidations
    H-->>A: Message with server ID and timestamp
    S-->>B: Invalidate queries
    B->>H: GET latest history and unread counts
    H->>P: Scope reads to recipient
    B->>H: PUT read through a seen message ID
```

Starting a conversation uses a canonical pair key from the sorted user IDs. The unique key and idempotent member inserts handle simultaneous starts in either direction. The API never accepts a sender ID from the client. Both reading and sending require membership.

Use a fresh UUID for each outgoing message and reuse it for retries. The unique key is `(conversationId, senderId, clientId)`. A first insert returns 201. An identical retry returns the original message with 200 and emits no second event. Changing the body for an existing key returns 409. Each append serializes on its own conversation row. Its server timestamp advances by at least one millisecond relative to the preceding append. This trades per-thread write throughput for deterministic ordering under concurrent sends.

History is newest first by `(createdAt, id)`. The inbox uses `(updatedAt, id)` and a lateral lookup for one last message per thread. Refresh the inbox from the first page after new activity because a thread can move ahead of its cursor. To acknowledge only what has been displayed, send `{ "throughId": "..." }` to the conversation read route. It updates only incoming messages through that position. Omitting the field marks all incoming messages currently in the conversation as read.

## Socket and notification contract

The socket handshake accepts `auth: { token: accessToken }`. An untrusted browser origin or an inactive session is rejected. The server assigns both rooms and never accepts a client-supplied room name. Session revocation disconnects all matching sockets. Token expiry disconnects the socket, so reconnect with a fresh token.

| Event | Recipient | Refresh |
| --- | --- | --- |
| `notification` | Notification owner | Notification list |
| `message` | Both conversation members | Inbox and open history |
| `unread` | Affected account | Unread totals and inbox counts |

These events contain no private content. A connected client can miss a hint between a database commit and an API restart. Reconnect and refresh from PostgreSQL to recover missed changes. Reads remain protected by the HTTP session and membership checks. This design assumes one Socket.IO server. Multiple replicas would need a shared adapter for room fan-out and revocation, plus session affinity if HTTP polling remains enabled.

## Verification

With the isolated test services running and the test database migrated, run from `backend/`:

```sh
npm test -- tests/media.test.ts tests/live.test.ts
```

The media tests use a real worker, Redis, MinIO, Sharp and generated images. They introduce a missing source object, restore it after the first failed attempt and also exercise terminal failure. The messaging tests use a real ephemeral HTTP server and Socket.IO clients, force a transport disconnect and verify authorization, replay, unread state and pagination against PostgreSQL.
