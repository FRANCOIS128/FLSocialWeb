// One description drives both the machine-readable contract and Swagger UI.
const ref = (name: string) => ({ $ref: '#/components/schemas/' + name })
const string = { type: 'string' }
const number = { type: 'integer', minimum: 0 }
const flag = { type: 'boolean' }
const optional = { ...string, nullable: true }
const time = { type: 'string', format: 'date-time' }
const text = { ...string, maxLength: 500 }
const id = { ...string, pattern: '^[a-zA-Z0-9_-]{1,100}$' }
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
})
const user = { id, username: string, displayName: string, avatar: string, bio: optional }
const message = { id, senderId: id, conversationId: id, clientId: string, content: string, createdAt: time }
const credentials = {
  username: { ...string, pattern: '^[a-zA-Z0-9_]{3,20}$' },
  password: { ...string, format: 'password', maxLength: 64 },
}
const models = {
  Error: object({ message: string, requestId: string }),
  Ok: object({ ok: flag }),
  User: object(user),
  Person: object({ ...user, followedByMe: flag }),
  Profile: object({
    ...user,
    followedByMe: flag,
    postCount: number,
    followerCount: number,
    followingCount: number,
  }),
  Auth: object({ user: ref('User'), accessToken: string }),
  Session: object({ id, current: flag, createdAt: time, expiresAt: time }),
  Post: object({
    id,
    author: ref('User'),
    content: text,
    imageUrl: optional,
    createdAt: time,
    updatedAt: time,
    likedByMe: flag,
    bookmarkedByMe: flag,
    likeCount: number,
    commentCount: number,
  }),
  Like: object({ likedByMe: flag, likeCount: number }),
  Bookmark: object({ bookmarkedByMe: flag }),
  Follow: object({ followedByMe: flag }),
  Comment: object({
    id,
    postId: id,
    parentId: optional,
    author: ref('User'),
    content: text,
    createdAt: time,
  }),
  Media: object({
    id,
    status: { type: 'string', enum: ['PENDING', 'READY', 'FAILED'] },
    url: optional,
    thumbnailUrl: optional,
  }),
  Notification: object({
    id,
    actor: ref('User'),
    type: { type: 'string', enum: ['LIKE', 'COMMENT', 'FOLLOW'] },
    postId: optional,
    readAt: { ...time, nullable: true },
    createdAt: time,
  }),
  Message: object(message),
  Conversation: object({
    id,
    peer: ref('User'),
    updatedAt: time,
    unreadCount: number,
    lastMessage: { ...object(message), nullable: true },
  }),
  Unread: object({ messages: number, notifications: number }),
  Health: object({ status: string }),
  Ready: object({ status: string, cache: string }),
}
type Model = keyof typeof models
const json = (schema: unknown) => ({ 'application/json': { schema } })
const paths: Record<string, Record<string, unknown>> = {}
const auth = { bearer: [] }
const file = { type: 'string', format: 'binary' }
function operation(
  method: string,
  path: string,
  summary: string,
  model: Model,
  options: {
    list?: boolean
    guest?: boolean
    login?: boolean
    cookie?: boolean
    body?: object
    query?: Record<string, unknown>
    status?: number
    upload?: boolean
    image?: boolean
    optional?: boolean
  } = {},
) {
  const {
    list,
    guest,
    login,
    cookie,
    body,
    query,
    status = 200,
    upload,
    image,
    optional: optionalBody,
  } = options
  const parameters: unknown[] = []
  for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
    parameters.push({
      name,
      in: 'path',
      required: true,
      schema: name === 'variant' ? { ...string, enum: ['image', 'thumbnail'] } : id,
    })
  }
  if (login || cookie)
    parameters.push({
      name: 'X-FLsocial',
      in: 'header',
      required: true,
      schema: { ...string, enum: ['1'], default: '1' },
    })
  if (list)
    parameters.push(
      { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
      { name: 'cursor', in: 'query', schema: string },
    )
  for (const [name, schema] of Object.entries(query ?? {})) parameters.push({ name, in: 'query', schema })
  const schema = list
    ? object({ items: { type: 'array', items: ref(model) }, nextCursor: optional })
    : ref(model)
  const success = {
    description: 'Success',
    content: image ? { 'image/webp': { schema: file } } : json(schema),
  }
  const url = path.startsWith('/api/') || ['/health', '/ready'].includes(path) ? path : '/api/v1' + path
  paths[url] ??= {}
  paths[url][method] = {
    summary,
    parameters,
    tags: [path.split('/')[1]],
    security: cookie ? [{ refreshCookie: [] }] : guest ? [{}, auth] : login ? [] : [auth],
    ...(body
      ? {
          requestBody: {
            required: !optionalBody,
            content: upload ? { 'multipart/form-data': { schema: body } } : json(body),
          },
        }
      : {}),
    responses: {
      [status]: success,
      ...(path.endsWith('/messages') && method === 'post'
        ? { 200: { ...success, description: 'Idempotent retry' } }
        : {}),
      default: {
        description: 'Request failed. See the message and request ID.',
        content: json(ref('Error')),
      },
    },
  }
}
const guest = { guest: true }
const list = { list: true }
const create = { status: 201 }
const q = { ...string, maxLength: 100 }
operation('get', '/health', 'Check process liveness', 'Health', guest)
operation('get', '/ready', 'Check database readiness', 'Ready', guest)
operation('post', '/auth/register', 'Create a user and session', 'Auth', {
  ...create,
  login: true,
  body: object({ ...credentials, password: { ...credentials.password, minLength: 8 } }),
})
operation('post', '/auth/login', 'Start a session', 'Auth', { login: true, body: object(credentials) })
operation('post', '/auth/refresh', 'Rotate the HttpOnly refresh cookie', 'Auth', { cookie: true })
operation('post', '/auth/logout', 'Revoke this session', 'Ok', { cookie: true })
operation('get', '/auth/sessions', 'List active sessions', 'Session', list)
operation('delete', '/auth/sessions/{id}', 'Revoke one of your sessions', 'Ok')
operation('get', '/me', 'Get your account', 'User')
operation('patch', '/me', 'Update your profile or attach a ready avatar', 'User', {
  body: {
    ...object(
      {
        displayName: { ...string, minLength: 1, maxLength: 60 },
        bio: { ...string, maxLength: 300 },
        avatarMediaId: id,
      },
      [],
    ),
    minProperties: 1,
  },
})
operation('get', '/users', 'Find people', 'Person', { ...guest, ...list, query: { q } })
operation('get', '/users/{id}', 'Read a public profile', 'Profile', guest)
for (const group of ['following', 'followers'])
  operation('get', '/users/{id}/' + group, 'List ' + group, 'Person', { ...guest, ...list, query: { q } })
operation('get', '/posts', 'Browse or search posts. Following requires a session.', 'Post', {
  ...guest,
  ...list,
  query: { feed: { ...string, enum: ['global', 'following'] }, q, authorId: id },
})
operation('get', '/posts/{id}', 'Read a post', 'Post', guest)
operation('post', '/posts', 'Publish text, an uploaded image or both', 'Post', {
  ...create,
  body: { ...object({ content: text, mediaId: id }, []), minProperties: 1 },
})
operation('patch', '/posts/{id}', 'Edit your post', 'Post', { body: object({ content: text }) })
operation('delete', '/posts/{id}', 'Delete your post', 'Ok')
operation('get', '/bookmarks', 'List saved posts in publication order', 'Post', list)
for (const [path, model] of [
  ['/users/{id}/follow', 'Follow'],
  ['/posts/{id}/like', 'Like'],
  ['/posts/{id}/bookmark', 'Bookmark'],
] as const) {
  operation('put', path, 'Add ' + model.toLowerCase(), model)
  operation('delete', path, 'Remove ' + model.toLowerCase(), model)
}
operation('get', '/posts/{id}/comments', 'List comments and replies', 'Comment', { ...list, ...guest })
operation('post', '/posts/{id}/comments', 'Comment or reply on this post', 'Comment', {
  ...create,
  body: object({ content: text, parentId: optional }, ['content']),
})
operation('patch', '/comments/{id}', 'Edit your comment', 'Comment', { body: object({ content: text }) })
operation('delete', '/comments/{id}', 'Delete your comment and retain replies', 'Ok')
operation('post', '/media', 'Queue a JPEG, WebP or PNG up to 5 MiB', 'Media', {
  status: 202,
  upload: true,
  body: object({ file }),
})
operation('get', '/media/{id}', 'Check processing status as the uploader', 'Media')
operation('get', '/media/{id}/{variant}', 'Stream an attached derivative', 'Media', { ...guest, image: true })
operation('get', '/notifications', 'List your notifications', 'Notification', list)
operation('put', '/notifications/read', 'Mark all as read', 'Ok')
operation('put', '/notifications/{id}/read', 'Mark one as read', 'Ok')
operation('get', '/unread', 'Get both unread counts', 'Unread')
operation('get', '/conversations', 'List your conversations', 'Conversation', list)
operation('get', '/conversations/{id}', 'Open a conversation you belong to', 'Conversation')
operation('post', '/conversations', 'Find or create a private conversation', 'Conversation', {
  body: object({ userId: id }),
})
operation('get', '/conversations/{id}/messages', 'Read message history', 'Message', list)
operation('post', '/conversations/{id}/messages', 'Send a message with a stable client ID', 'Message', {
  ...create,
  body: object({
    content: { ...string, minLength: 1, maxLength: 2000 },
    clientId: { ...string, pattern: '^[a-zA-Z0-9_-]{1,80}$' },
  }),
})
operation('put', '/conversations/{id}/read', 'Mark messages read through an optional message ID', 'Ok', {
  body: object({ throughId: id }, []),
  optional: true,
})
export const specification = {
  openapi: '3.0.3',
  info: {
    title: 'FLsocial API',
    version: '1.0.0',
    description:
      'FLsocial 2.0 uses /api/v1. Register or sign in, then paste the short-lived accessToken in Authorize. Browser clients send credentials on authentication requests. Follow nextCursor until null.',
  },
  paths,
  components: {
    schemas: models,
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'fl_refresh' },
    },
  },
}
