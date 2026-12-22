import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { app } from '../src/app.js'
import type { User } from '@prisma/client'
import { publicUser } from '../src/http.js'
export function header(token: string) {
  return { Authorization: 'Bearer ' + token }
}
export const password = 'Synthetic-123'
export async function register(username = 'u' + randomUUID().replaceAll('-', '').slice(0, 15)) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('X-FLsocial', '1')
    .send({ username, password })
    .expect(201)
  return res.body as { user: Pick<User, keyof typeof publicUser>; accessToken: string }
}
