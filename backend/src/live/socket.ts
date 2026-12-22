import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { authenticate } from '../auth.js'
import { origins } from '../config.js'

let live: Server | undefined
const userRoom = (id: string) => 'user:' + id
const sessionRoom = (id: string) => 'session:' + id

export function startLive(server: HttpServer) {
  const io = new Server(server, {
    cors: { origin: origins, credentials: true },
    allowRequest: (req, done) => done(null, !req.headers.origin || origins.includes(req.headers.origin)),
    maxHttpBufferSize: 16 * 1024,
  })
  live = io
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token
      if (typeof token !== 'string') return next(new Error('Unauthorized'))
      socket.data.auth = await authenticate(token)
      next()
    } catch {
      next(new Error('Unauthorized'))
    }
  })
  io.on('connection', socket => {
    const { userId, sessionId, exp } = socket.data.auth
    socket.join([userRoom(userId), sessionRoom(sessionId)])
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, exp * 1000 - Date.now()))
    socket.once('disconnect', () => clearTimeout(expiry))
  })
}

export function revokeSession(id: string) {
  live?.in(sessionRoom(id)).disconnectSockets(true)
}

// The HTTP handlers remain the sole authorization boundary for reading content.
export function notify(userId: string) {
  live?.to(userRoom(userId)).emit('notification')
  updateUnread(userId)
}

export function messageSent(sender: string, recipient: string) {
  live?.to([userRoom(sender), userRoom(recipient)]).emit('message')
  updateUnread(recipient)
}

export function updateUnread(userId: string) {
  live?.to(userRoom(userId)).emit('unread')
}

export async function stopLive() {
  await live?.close()
  live = undefined
}
