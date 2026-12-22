import { infiniteQueryOptions, QueryClient, useInfiniteQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { Auth, Page, User } from './types'

export const origin = (import.meta.env.VITE_API_URL as string).replace(/\/$/, '')
export const asset = (url: string) => (url.startsWith('/api/') ? origin + url : url)

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export const cache = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, error) => count < 1 && (!(error instanceof RequestError) || error.status >= 500),
    },
  },
})

let auth: Auth | null = null
let refreshing: Promise<void> | undefined
const listeners = new Set<() => void>()

function update(next: Auth | null) {
  if (auth?.user.id !== next?.user.id) cache.clear()
  auth = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useAuth() {
  return useSyncExternalStore(subscribe, () => auth)
}

export function updateUser(user: User) {
  if (auth?.user.id === user.id) update({ ...auth, user })
}

type Method = 'GET' | 'POST' | 'DELETE' | 'PUT' | 'PATCH'

async function send<T>(path: string, method: Method, body?: unknown, token?: string): Promise<T> {
  const headers = new Headers({ 'X-FLsocial': '1' })
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (body && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const response = await fetch(origin + '/api/v1' + path, {
    method,
    headers,
    credentials: 'include',
    body: body instanceof FormData ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(body instanceof FormData ? 45_000 : 20_000),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new RequestError(response.status, error?.message ?? 'Could not reach FLsocial. Try again.')
  }
  return response.json()
}

// Serialize cookie rotation in this browser, including across tabs where Web Locks is supported.
async function withCookieLock(operation: () => Promise<void>): Promise<void> {
  return navigator.locks ? navigator.locks.request('flsocial-auth', operation) : operation()
}

export function refresh() {
  if (!refreshing) {
    refreshing = withCookieLock(async () => {
      try {
        update(await send<Auth>('/auth/refresh', 'POST'))
      } catch (e) {
        if (!(e instanceof RequestError && e.status === 401)) throw e
        update(null)
      }
    }).finally(() => {
      refreshing = undefined
    })
  }
  return refreshing
}

export function authenticate(
  action: 'login' | 'register',
  credentials: { username: string; password: string },
) {
  return withCookieLock(async () => {
    update(await send<Auth>('/auth/' + action, 'POST', credentials))
  })
}

export function logout() {
  return withCookieLock(async () => {
    await send('/auth/logout', 'POST', undefined, auth?.accessToken)
    update(null)
  })
}

export async function api<T = unknown>(
  path: string,
  method: Method = 'GET',
  body?: unknown,
): Promise<T> {
  const session = auth
  try {
    return await send<T>(path, method, body, session?.accessToken)
  } catch (error) {
    if (!(error instanceof RequestError && error.status === 401 && session)) throw error
    if (session.accessToken === auth?.accessToken) await refresh()
    // Never replay a mutation on behalf of a different account.
    if (session.user.id !== auth?.user.id) throw error
    return send<T>(path, method, body, auth.accessToken)
  }
}

function listOptions<T>(key: string, path: string) {
  return infiniteQueryOptions({
    queryKey: [key, path],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const suffix = pageParam
        ? (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(pageParam)
        : ''
      return api<Page<T>>(path + suffix)
    },
    getNextPageParam: (page) => page.nextCursor,
  })
}

export function useList<T>(key: string, path: string, enabled = true) {
  return useInfiniteQuery({ ...listOptions<T>(key, path), enabled })
}

// A visitor can request public data while the cookie refresh is in flight.
// update() clears these anonymous queries before an authenticated view mounts.
export function prefetchHome() {
  if (auth || location.pathname !== '/') return
  const feed = cache.prefetchInfiniteQuery(listOptions('posts', '/posts'))
  if (window.matchMedia('(min-width: 1021px)').matches)
    void cache.prefetchInfiniteQuery(listOptions('people', '/users'))
  return feed
}

export async function invalidate(...keys: string[]) {
  await Promise.all(keys.map((key) => cache.invalidateQueries({ queryKey: [key] })))
}
