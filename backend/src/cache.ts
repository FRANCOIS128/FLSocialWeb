import { Redis } from 'ioredis'
import { env, logger } from './config.js'

export const cache = { hits: 0, misses: 0, errors: 0, coalesced: 0 }
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  connectTimeout: 1000,
  commandTimeout: 400,
  lazyConnect: !env.CACHE_ENABLED,
})
redis.on('error', () => logger.warn('Cache unavailable'))
const pending = new Map<string, Promise<unknown>>()
const ns = 'fl:v2:'
// Never serve a late fill from a previous generation after a write.
export async function cached<T>(scope: string, key: string, load: () => Promise<T>): Promise<T> {
  if (!env.CACHE_ENABLED) return load()
  const version = ns + scope
  let entry: string
  try {
    const epoch = (await redis.get(version)) ?? '0'
    entry = version + ':' + epoch + ':' + key
    const data = await redis.get(entry)
    if (data !== null) {
      cache.hits++
      return JSON.parse(data)
    }
  } catch {
    cache.errors++
    return load()
  }
  const active = pending.get(entry)
  if (active) {
    cache.coalesced++
    return active as Promise<T>
  }
  cache.misses++
  const task = load().then(async (result) => {
    try {
      await redis.set(entry, JSON.stringify(result), 'EX', 30)
    } catch {
      cache.errors++
    }
    return result
  })
  pending.set(entry, task)
  try {
    return await task
  } finally {
    pending.delete(entry)
  }
}
export async function invalidate(...scopes: string[]) {
  if (!env.CACHE_ENABLED) return
  try {
    await Promise.all(scopes.map((scope) => redis.incr(ns + scope)))
  } catch {
    cache.errors++
  }
}
