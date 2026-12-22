# HTTP API

Open [Swagger UI](http://localhost:8080/api/docs/) in the local stack or import [OpenAPI JSON](openapi.json). The running API serves the same specification at /api/openapi.json. After editing the [typed definition](../backend/src/openapi.ts), rebuild the backend and run `npm run api:export`. CI checks the export against Git and a test compares the paths with the registered routers.

## Conventions

- The business prefix is `/api/v1`. Product version 2.0 introduces the first versioned contract. Earlier unversioned endpoints are retired.
- A single resource is returned directly. Collections return items and nextCursor. Pass that value as cursor verbatim. A null cursor is the end. Limit defaults to 20 and ranges from 1 to 50. Results are newest first. IDs are opaque strings. Timestamps use ISO 8601.
- Registration and login accept username and password, then return user and accessToken. Set the Authorization header to Bearer followed by the token. All authentication POSTs require the X-FLsocial header with value 1. Include browser credentials so refresh and logout can use the HttpOnly cookie. Refresh rotates the cookie and returns the same shape. Session deletion can revoke another device owned by the same user.
- Image writes use multipart form data with one file field named file. A 202 response identifies the job. Poll the owner-only media endpoint until READY or FAILED. Pass a ready ID as mediaId on a post or avatarMediaId on your profile. Public derivatives become available after the attachment transaction. Relative /api URLs resolve against the API origin. Legacy /images paths resolve against the frontend.
- Edge writes use PUT to establish a relationship and DELETE to remove it. Repeating the same operation leaves the same final state. A message clientId must remain stable when retrying the same send. Reusing it for different content yields 409. Ordinary post and comment creation has no such retry key.
- Successful responses use 200, newly created posts, comments, accounts and messages use 201, and queued uploads use 202. A message replay returns 200. Errors include message and requestId. Invalid input uses 400, missing authentication 401, rejected origins or CSRF checks 403, absent or inaccessible resources 404, conflicts 409, excess bytes 413, invalid file types 415, throttling 429 and unavailable storage 503.

## Route groups

| Group | Routes relative to /api/v1 |
| --- | --- |
| Sessions | POST /auth/register, /auth/login, /auth/refresh, /auth/logout. GET /auth/sessions. DELETE /auth/sessions/{id}. |
| Profiles | GET and PATCH /me. GET /users?q=, /users/{id}, /users/{id}/followers, /users/{id}/following. |
| Feed | GET /posts?feed=global or following. Optional q and authorId. POST /posts. GET, PATCH and DELETE /posts/{id}. |
| Relationships | PUT or DELETE /posts/{id}/like, /posts/{id}/bookmark and /users/{id}/follow. GET /bookmarks. |
| Threads | GET and POST /posts/{id}/comments. Optional parentId on replies. PATCH and DELETE /comments/{id}. |
| Activity | GET /notifications and /unread. PUT /notifications/read and /notifications/{id}/read. |
| Inbox | GET and POST /conversations. GET /conversations/{id}. GET and POST /conversations/{id}/messages. PUT /conversations/{id}/read with optional throughId. |
| Media | POST /media. GET /media/{id} and /media/{id}/{image or thumbnail}. |

The [realtime protocol](async.md) uses Socket.IO for invalidation signals. Missed events are recovered through these HTTP reads. Outside the business prefix, the API process exposes /health and /ready. The local proxy serves the frontend and forwards /api and /socket.io.
