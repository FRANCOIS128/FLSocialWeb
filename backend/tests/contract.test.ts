import { expect, it } from 'vitest'
import request from 'supertest'
import { app } from '../src/app.js'
import { specification } from '../src/openapi.js'
import { authRouter } from '../src/auth.js'
import { liveRouter } from '../src/live/index.js'
import { mediaRouter } from '../src/media/index.js'
import { users } from '../src/social/users.js'
import { comments } from '../src/social/comments.js'
import { posts } from '../src/social/posts.js'

it('publishes the same method/path inventory as the mounted business routers', async () => {
  const doc = await request(app).get('/api/openapi.json').expect(200)
  expect(doc.body).toEqual(specification)
  const actual: string[] = []
  for (const router of [authRouter, liveRouter, mediaRouter, users, comments, posts]) {
    for (const layer of router.stack) {
      if (!layer.route) continue
      const path =
        '/api/v1' +
        (router === authRouter ? '/auth' : '') +
        String(layer.route.path).replace(/:(\w+)/g, '{$1}')
      for (const method of new Set(layer.route.stack.map((handler) => handler.method)))
        actual.push(method + ' ' + path)
    }
  }
  const advertised = Object.entries(specification.paths)
    .filter(([path]) => path.startsWith('/api/v1/'))
    .flatMap(([path, methods]) => Object.keys(methods).map((method) => method + ' ' + path))
  expect(actual.sort()).toEqual(advertised.sort())
  await request(app).get('/api/docs/').expect(200).expect('Content-Type', /html/)
})
