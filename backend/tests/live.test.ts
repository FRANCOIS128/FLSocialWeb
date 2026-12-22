import { once } from 'node:events'
import { createServer } from 'node:http'
import { type AddressInfo } from 'node:net'
import { io, type Socket } from 'socket.io-client'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { authenticate } from '../src/auth.js'
import { db } from '../src/db.js'
import { startLive, stopLive } from '../src/live/index.js'
import { header, register } from './helpers.js'

const server = createServer(app)
const api = request(server)
const root = '/api/v1'
const conversations = root + '/conversations'
const notifications = root + '/notifications'
const clients: Socket[] = []

beforeAll(async () => {
  startLive(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
})
afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect()
})
afterAll(() => stopLive())

function connect(token: string, origin?: string) {
  const port = (server.address() as AddressInfo).port
  const client = io(`http://127.0.0.1:${port}`, {
    auth: { token }, transports: ['websocket'], forceNew: true,
    reconnectionDelay: 100, reconnectionDelayMax: 200,
    extraHeaders: origin ? { Origin: origin } : undefined,
  })
  clients.push(client)
  return client
}

function event(client: Socket, name: string) {
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), 5000)
    client.once(name, (data: unknown) => {
      clearTimeout(timer)
      resolve(data)
    })
  })
}

it('refuses invalid credentials and origins, disconnects all devices sharing a revoked session', async () => {
  const { accessToken } = await register()
  const { sessionId } = await authenticate(accessToken)
  await event(connect('not-valid'), 'connect_error')
  await event(connect(accessToken, 'https://not-allowed.invalid'), 'connect_error')
  const clients = [connect(accessToken), connect(accessToken, 'http://localhost:5173')]
  await Promise.all(clients.map(s => event(s, 'connect')))
  const closed = Promise.all(clients.map(s => event(s, 'disconnect')))
  await api.delete(`${root}/auth/sessions/${sessionId}`).set(header(accessToken)).expect(200)
  await closed
  await event(connect(accessToken), 'connect_error')
})

it('persists a single conversation and one message for concurrent retries, with member-only access', async () => {
  const [a, b, c] = await Promise.all([register(), register(), register()])
  const post = (token: string, userId: string) => api.post(conversations).set(header(token)).send({ userId })
  const opened = await Promise.all([post(a.accessToken, b.user.id), post(b.accessToken, a.user.id)])
  const { id } = opened[0].body
  expect(id).toBeTruthy()
  expect(opened[0].body.peer.id).toBe(b.user.id)
  expect(opened[1].body).toMatchObject({ id, peer: { id: a.user.id }, unreadCount: 0, lastMessage: null })
  await post(a.accessToken, a.user.id).expect(400)
  await post(a.accessToken, 'missing').expect(404)
  await api.get(conversations).set(header(c.accessToken)).expect(200, { items: [], nextCursor: null })

  const detail = await api.get(`${conversations}/${id}`).set(header(a.accessToken)).expect(200)
  expect(detail.body).toMatchObject({ id, peer: { id: b.user.id } })
  await api.get(`${conversations}/${id}`).set(header(c.accessToken)).expect(404)
  const messages = `${conversations}/${id}/messages`
  const read = `${conversations}/${id}/read`
  const body = { clientId: crypto.randomUUID(), content: 'Meet at noon?' }
  const send = (token: string) => api.post(messages).set(header(token)).send(body)
  await api.get(messages).set(header(c.accessToken)).expect(404)
  await send(c.accessToken).expect(404)
  await api.put(read).set(header(c.accessToken)).expect(404)
  await api.post(messages).set(header(a.accessToken)).send({ ...body, content: '   ' }).expect(400)
  const attempts = await Promise.all(Array.from({ length: 6 }, () => send(a.accessToken)))
  expect(attempts.map(r => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201])
  expect(new Set(attempts.map(r => r.body.id)).size).toBe(1)
  await api.post(messages).set(header(a.accessToken)).send({ ...body, content: 'Changed' }).expect(409)
  expect(await db.message.count({ where: { conversationId: id } })).toBe(1)
  const { body: inbox } = await api.get(conversations).set(header(b.accessToken)).expect(200)
  expect(inbox.items[0]).toMatchObject({ id, unreadCount: 1, lastMessage: body })
  const other = await post(b.accessToken, c.user.id)
  const newest = await api.get(conversations + '?limit=1').set(header(b.accessToken)).expect(200)
  expect(newest.body.items[0].id).toBe(other.body.id)
  const older = await api.get(conversations).query({ cursor: newest.body.nextCursor }).set(header(b.accessToken))
  expect(older.body.items[0].id).toBe(id)
})

it('orders simultaneous sends by server time and rejects unknown read markers', async () => {
  const [a, b] = await Promise.all([register(), register()])
  const room = await api.post(conversations).set(header(a.accessToken)).send({ userId: b.user.id })
  const path = `${conversations}/${room.body.id}`
  await Promise.all(Array.from({ length: 8 }, (_, index) => {
    const sender = index % 2 === 0 ? a : b
    return api.post(path + '/messages').set(header(sender.accessToken))
      .send({ content: String(index), clientId: crypto.randomUUID() }).expect(201)
  }))
  const { body } = await api.get(path + '/messages').set(header(b.accessToken)).expect(200)
  const times = body.items.map((m: { createdAt: string }) => Date.parse(m.createdAt)) as number[]
  expect(times).toHaveLength(8)
  expect(times.slice(1).every((time, index) => time < times[index])).toBe(true)
  const detail = await api.get(path).set(header(b.accessToken)).expect(200)
  expect(detail.body).toMatchObject({ unreadCount: 4, lastMessage: { id: body.items[0].id } })
  await api.put(path + '/read').set(header(b.accessToken)).send({ throughId: 'missing' }).expect(404)
})

it('delivers private updates, restores missed history in order after reconnect and acknowledges a prefix', async () => {
  const [a, b, c] = await Promise.all([register(), register(), register()])
  const room = await api.post(conversations).set(header(a.accessToken)).send({ userId: b.user.id })
  const path = `${conversations}/${room.body.id}`
  const recipient = connect(b.accessToken)
  const outsider = connect(c.accessToken)
  let leaked = false
  outsider.on('message', () => { leaked = true })
  await Promise.all([event(recipient, 'connect'), event(outsider, 'connect')])
  const signals = Promise.all([event(recipient, 'message'), event(recipient, 'unread')])
  const send = (content: string) => api.post(path + '/messages').set(header(a.accessToken))
    .send({ content, clientId: crypto.randomUUID() }).expect(201)
  const first = await send('first')
  await signals
  recipient.disconnect()
  await send('second')
  expect(recipient.connected).toBe(false)
  await event(recipient.connect(), 'connect')
  const reconnected = event(recipient, 'connect')
  recipient.io.engine.close()
  await reconnected
  const next = await api.get(path + '/messages?limit=1').set(header(b.accessToken)).expect(200)
  expect(next.body.items[0].content).toBe('second')
  const previous = await api.get(path + '/messages').set(header(b.accessToken))
    .query({ cursor: next.body.nextCursor }).expect(200)
  expect(previous.body.items[0].id).toBe(first.body.id)
  expect(previous.body.nextCursor).toBeNull()
  const unread = (n: number) => api.get(root + '/unread').set(header(b.accessToken))
    .expect(200, { messages: n, notifications: 0 })
  await unread(2)
  await api.put(path + '/read').set(header(b.accessToken)).send({ throughId: first.body.id }).expect(200)
  await unread(1)
  await api.put(path + '/read').set(header(b.accessToken)).expect(200)
  await unread(0)
  const afterReconnect = event(recipient, 'message')
  await send('third')
  await afterReconnect
  await unread(1)
  expect(leaked).toBe(false)
})

it('routes committed notifications to their owner and scopes read status', async () => {
  const [a, b] = await Promise.all([register(), register()])
  const recipient = connect(b.accessToken)
  await event(recipient, 'connect')
  const signal = event(recipient, 'notification')
  await api.put(`${root}/users/${b.user.id}/follow`).set(header(a.accessToken)).expect(200)
  await signal
  const post = await api.post(root + '/posts').set(header(b.accessToken)).send({ content: 'Home' }).expect(201)
  await api.put(`${root}/posts/${post.body.id}/like`).set(header(a.accessToken)).expect(200)
  const { body } = await api.get(notifications + '?limit=1').set(header(b.accessToken)).expect(200)
  const item = body.items[0]
  expect(item).toMatchObject({ type: 'LIKE', actor: { id: a.user.id }, readAt: null, postId: post.body.id })
  const more = await api.get(notifications).query({ cursor: body.nextCursor }).set(header(b.accessToken))
  expect(more.body.items[0].type).toBe('FOLLOW')
  const path = `${notifications}/${item.id}/read`
  await api.put(path).set(header(a.accessToken)).expect(404)
  const count = (n: number) => api.get(root + '/unread').set(header(b.accessToken))
    .expect(200, { messages: 0, notifications: n })
  await count(2)
  await api.put(path).set(header(b.accessToken)).expect(200)
  await count(1)
  await api.put(notifications + '/read').set(header(b.accessToken)).expect(200)
  await count(0)
})
