import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { cache, cached, invalidate, redis } from '../src/cache.js'

beforeAll(async () => {
  if (redis.status !== 'ready') await once(redis, 'ready')
})
afterAll(() => redis.disconnect())

it('coalesces concurrent cold loaders and prevents a late fill from overwriting a new generation', async () => {
  const scope = 'profile:' + randomUUID()
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<string>()
  let loads = 0
  const read = () =>
    cached(scope, 'public', async () => {
      loads++
      started.resolve()
      return release.promise
    })
  const staleReader = read()
  await started.promise
  const before = cache.coalesced
  const second = read()
  await expect.poll(() => cache.coalesced).toBe(before + 1)
  expect(loads).toBe(1)
  await invalidate(scope)
  expect(await cached(scope, 'public', async () => 'new name')).toBe('new name')
  release.resolve('old name')
  expect(await Promise.all([staleReader, second])).toEqual(['old name', 'old name'])
  expect(await read()).toBe('new name')
  expect(loads).toBe(1)
})

it('releases the pending loader after a transient database failure', async () => {
  const scope = randomUUID()
  await expect(
    cached(scope, 'test', async () => {
      throw new Error('read failed')
    }),
  ).rejects.toThrow('read failed')
  await expect(cached(scope, 'test', async () => 'recovered')).resolves.toBe('recovered')
})
