import { io } from 'socket.io-client'
import { origin, refresh, invalidate } from './api'

export function connectLive(token: string) {
  const socket = io(origin || window.location.origin, {
    auth: { token },
    withCredentials: true,
    // The standalone demo's external rewrite does not accept WebSocket upgrades.
    ...(import.meta.env.VITE_SPLIT_DEMO === '1' ? { transports: ['polling'] } : {}),
  })
  // The socket sends invalidations only. A reconnect also covers offline events.
  socket.on('connect', () => void invalidate('unread', 'notifications', 'messages', 'conversations'))
  socket.on('message', () => void invalidate('messages', 'conversations'))
  socket.on('notification', () => void invalidate('notifications'))
  socket.on('unread', () => void invalidate('unread', 'conversations'))
  let closed = false
  let retry: ReturnType<typeof setTimeout>
  function rotate() {
    refresh().catch(() => {
      if (closed) return
      retry = setTimeout(rotate, 5_000)
    })
  }
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') rotate()
  })
  socket.on('connect_error', (error) => {
    if (error.message === 'Unauthorized') rotate()
  })
  return () => {
    closed = true
    clearTimeout(retry)
    socket.removeAllListeners()
    socket.close()
  }
}
