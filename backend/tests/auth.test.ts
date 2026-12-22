import request from 'supertest'
import jwt from 'jsonwebtoken'
import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { app } from '../src/app.js'
import { db } from '../src/db.js'
import { env } from '../src/config.js'
import { header, register, password } from './helpers.js'

const api = request(app)
const root = '/api/v1'
const post = (path: string) => api.post(root + '/auth/' + path).set('X-FLsocial', '1')
const cookie = (response: request.Response) => response.get('Set-Cookie')![0].split(';')[0]

it('checks origins, JSON, request IDs and browser CSRF headers before handling credentials', async () => {
  await api.get('/health').expect(200)
  await api.get('/ready').expect(200)
  await post('refresh').set('Origin', 'https://foreign.example').expect(403)
  await api.post(root + '/auth/refresh').expect(403)
  const res = await post('login').set('Origin', 'http://localhost:5173').type('json').send('{').expect(400)
  expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173')
  expect(res.headers['access-control-allow-credentials']).toBe('true')
  expect(res.body.requestId).toBe(res.headers['x-request-id'])
  await post('register').send({ username: 'invalid name', password }).expect(400)
  await post('refresh').expect(401)
  await api.get(root + '/me').expect(401)
})

it('protects secrets, handles duplicate registrations and rejects expired or tampered JWTs', async () => {
  const username = 'A' + randomUUID().slice(0, 8)
  const creds = { username, password }
  const result = await Promise.all([post('register').send(creds), post('register').send(creds)])
  expect(result.map((r) => r.status).sort()).toEqual([201, 409])
  const created = result.find((r) => r.status === 201)!
  expect(created.body.user).not.toHaveProperty('password')
  expect(created.get('Set-Cookie')![0]).toMatch(/HttpOnly.*SameSite=Lax/)
  const { id } = created.body.user
  const row = await db.user.findUniqueOrThrow({ where: { id }, include: { sessions: true } })
  expect(row.password.startsWith('$2')).toBe(true)
  expect(row.sessions[0].tokenHash).not.toEqual(cookie(created).split('=')[1])
  await post('login').send({ username, password: 'wrong' }).expect(401)
  const expired = jwt.sign({ sid: row.sessions[0].id }, env.ACCESS_TOKEN_SECRET, {
    expiresIn: -10,
    subject: id,
    audience: 'flsocial-api',
    issuer: 'flsocial',
  })
  for (const token of [expired, created.body.accessToken + 'edited'])
    await api
      .get(root + '/me')
      .set(header(token))
      .expect(401)
  await api
    .get(root + '/me')
    .set(header(created.body.accessToken))
    .expect(200, created.body.user)
})

it('rotates atomically, protects sessions from another account and revokes access immediately', async () => {
  const owner = await register(),
    other = await register()
  const login = await post('login').send({ username: owner.user.username, password }).expect(200)
  const old = cookie(login)
  const attempts = await Promise.all([post('refresh').set('Cookie', old), post('refresh').set('Cookie', old)])
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 401])
  const fresh = attempts.find((r) => r.status === 200)!
  expect(cookie(fresh)).not.toEqual(old)
  await post('refresh').set('Cookie', old).expect(401)
  const sessions = await api
    .get(root + '/auth/sessions')
    .set(header(owner.accessToken))
    .expect(200)
  expect(sessions.body.items).toHaveLength(2)
  expect(sessions.text).not.toContain('tokenHash')
  const target = sessions.body.items.find((s: { current: boolean }) => !s.current)
  const path = root + '/auth/sessions/' + target.id
  await api.delete(path).set(header(other.accessToken)).expect(404)
  await api.delete(path).set(header(owner.accessToken)).expect(200)
  await api
    .get(root + '/me')
    .set(header(fresh.body.accessToken))
    .expect(401)
  await post('refresh').set('Cookie', cookie(fresh)).expect(401)
  await post('logout').set(header(owner.accessToken)).expect(200)
  await api
    .get(root + '/me')
    .set(header(owner.accessToken))
    .expect(401)
  await post('logout').set('Cookie', old).expect(200)
})
it('accepts a legacy bcrypt user and lets cookie-only logout revoke its access token', async () => {
  const bcrypt = await import('bcryptjs')
  const username = 'old_' + randomUUID().slice(0, 8)
  const legacy = 'old123'
  await db.user.create({
    data: {
      username,
      password: await bcrypt.hash(legacy, 10),
      displayName: 'Old user',
      avatar: '/images/profile/profile_1.png',
    },
  })
  const result = await post('login').send({ username, password: legacy }).expect(200)
  await post('logout').set('Cookie', cookie(result)).expect(200)
  await api
    .get(root + '/me')
    .set(header(result.body.accessToken))
    .expect(401)
  await post('refresh').set('Cookie', cookie(result)).expect(401)
})

it('enforces the authentication rate limit', async () => {
  for (let i = 0; i < 50; i++)
    await post('login')
      .send({})
      .expect((r) => expect([400, 429]).toContain(r.status))
  await post('login').send({}).expect(429)
})
